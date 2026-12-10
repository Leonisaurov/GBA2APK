#!/usr/bin/env python3
"""Generated Player Bluetooth gate; run only on the owned pair of disposable AVDs."""
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor


def load(name):
    p = Path(__file__).with_name(name + ".py")
    spec = importlib.util.spec_from_file_location(name, p)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


dual = load("sdk-link-dual")
lab = dual.lab


def pick(nodes, pkg, label, prefix=False):
    for n in nodes:
        if n.get("package") != pkg or n.get("enabled") != "true" or n.get("clickable") != "true":
            continue
        values = (n.get("text", ""), n.get("content-desc", ""))
        if any((v.startswith(label) if prefix else v.casefold() == label.casefold()) for v in values):
            try:lab.center(n)
            except lab.Fail:continue
            yield n


def unique(choices):
    choices = list(choices)
    return choices[0] if len(choices) == 1 else None


def tap(d, app, label, stage, prefix=False):
    n = lab.wait(stage, lambda: unique(pick(d.dump(), app, label, prefix)), 16)
    d.tap(*lab.center(n))


def player_menu(d, app):
    tap(d,app,"Menú del juego","Player toolbar did not open")
    tap(d,app,"Link Bluetooth experimental","Bluetooth tile did not open")


def allow_nearby(d, app):
    tap(d,app,"Continuar","Bluetooth permission rationale missing")
    pkg = "com.android.permissioncontroller"
    def approved_control():
        nodes = d.dump()
        controls = [n for n in pick(nodes,pkg,"Allow")
                    if n.get("resource-id") == pkg + ":id/permission_allow_button"]
        return unique(controls) if any(n.get("package")==pkg and
                          "nearby devices" in n.get("text","").lower() for n in nodes) else None
    n = lab.wait("No exact Android Nearby devices prompt",approved_control,16)
    d.tap(*lab.center(n))
    def evidence():
        state = d.run("shell","dumpsys","package",app,seconds=6,optional=True) or b""
        return True if b"android.permission.BLUETOOTH_CONNECT: granted=true" in state else None
    lab.wait("Android did not grant nearby permission",evidence,12)


def dialog_list(nodes,app,title,label,prefix=False):
    if not any(n.get("package")==app and n.get("text")==title for n in nodes):
        return None
    lists=[n for n in nodes if n.get("package")==app and n.get("class")=="android.widget.ListView"]
    if len(lists)!=1:
        return None
    rows=[n for n in lists[0].iter("node") if n.get("package")==app and n.get("enabled")=="true" and
            (n.get("text","").startswith(label) if prefix else n.get("text")==label)]
    return unique(rows)


def role_menu(d, app, host):
    option = "Anfitrión: crear invitación" if host else "Invitado: usar invitación"
    action = lambda:dialog_list(d.dump(),app,"Link Bluetooth experimental",option)
    if action() is None:
        player_menu(d,app)
    d.tap(*lab.center(lab.wait("Bluetooth role chooser missing",action,16)))
    expected = "MakerClassicLab-Guest" if host else "MakerClassicLab-Host"
    choose=lambda:dialog_list(d.dump(),app,"Selecciona el dispositivo emparejado",expected+" · ",True)
    d.tap(*lab.center(lab.wait("Expected unique bonded peer row missing",choose,16)))


def private(d,app,operation,*args,data=None):
    p = subprocess.run(d.cmd + ["shell","-T","run-as",app,*args],
                       input=b"" if data is None else data,stdout=subprocess.PIPE,stderr=subprocess.PIPE,
                       timeout=10)
    if p.returncode or p.stderr:
        raise lab.Fail("Private fixture invitation " + operation + " failed")
    return p.stdout


def handoff(h, g, host, guest):
    secret = private(h,host,"read","/system/bin/cat","files/ci-invite-out")
    try:
        private(h,host,"unlink","/system/bin/rm","files/ci-invite-out")
        if re.fullmatch(rb"CB1\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{32}",secret) is None:
            raise lab.Fail("Malformed private invitation fixture")
        private(g,guest,"mkdir","/system/bin/mkdir","-p","files")
        if private(g,guest,"write","/system/bin/tee","files/ci-invite-in",data=secret) != secret:
            raise lab.Fail("Private invitation fixture failed readback")
    finally:
        del secret


def marks(d,app):
    pid = (d.run("shell","pidof",app,seconds=7,optional=True) or b"").strip()
    if re.fullmatch(rb"[0-9]+",pid) is None:
        raise lab.Fail("Exact Player process not present")
    raw = d.run("logcat","-d","--pid="+pid.decode(),"-s","MakerClassicPlayer:I",seconds=7,optional=True) or b""
    return re.findall(rb"MakerClassicPlayer:\s+(PLAYER_CLASSIC_[A-Z_]+)\s*$",raw,re.M)


def wait_mark(d,app,before,key):
    finished={b"PLAYER_CLASSIC_OWNER_GATE_BUSY",b"PLAYER_CLASSIC_OWNER_GATE_STALE",
              b"PLAYER_CLASSIC_OWNER_GATE_FAILED",b"PLAYER_CLASSIC_CABLE_SOLO",
              b"PLAYER_CLASSIC_CANVAS_RED"}
    def probe():
        seen=marks(d,app)
        if seen.count(key)>before.count(key):
            return True
        if key not in {b"PLAYER_CLASSIC_ATTEMPT_ENDED",b"PLAYER_CLASSIC_DENIED_TAP"}:
            for stop in sorted(finished):
                if seen.count(stop)>before.count(stop):
                    raise lab.Fail(stop.decode())
        return None
    lab.wait("Did not attest expected " + key.decode(),probe,24)
    print("Observed "+key.decode(),flush=True)


def journey(h,g,happ,gapp,accept):
    hb,gb = marks(h,happ),marks(g,gapp)
    # Selecting guest first means its real code dialog is visible before the
    # expiring host invite; run-as imports bytes, but cannot grant consent.
    role_menu(g,gapp,False)
    role_menu(h,happ,True)
    wait_mark(h,happ,hb,b"PLAYER_CLASSIC_INVITE_READY")
    handoff(h,g,happ,gapp)
    tap(g,gapp,"Conectar","Guest did not explicitly connect")
    decision="Autorizar" if accept else "Rechazar"
    def control():
        nodes=h.dump()
        if not any(n.get("package")==happ and
                   n.get("text")=="Autorizar Link Bluetooth" for n in nodes):
            return None
        return unique(pick(nodes,happ,decision))
    n=lab.wait("Missing exact Bluetooth approval dialog",control,26)
    h.tap(*lab.center(n))
    print("Player consent control tapped: " + ("accept" if accept else "reject"),flush=True)
    key=b"PLAYER_CLASSIC_APPROVED_TAP" if accept else b"PLAYER_CLASSIC_DENIED_TAP"
    wait_mark(h,happ,hb,key)
    outcome=b"PLAYER_CLASSIC_CHANNEL_ACCEPTED" if accept else b"PLAYER_CLASSIC_ATTEMPT_ENDED"
    for d,app,base in ((h,happ,hb),(g,gapp,gb)):
        wait_mark(d,app,base,outcome)
        if accept:
            wait_mark(d,app,base,b"PLAYER_CLASSIC_OWNER_STARTED")
        if not accept and marks(d,app).count(b"PLAYER_CLASSIC_CHANNEL_ACCEPTED")!=base.count(b"PLAYER_CLASSIC_CHANNEL_ACCEPTED"):
            raise lab.Fail("Accepted marker after explicit reject")
        if not accept:
            tap(d,app,"Aceptar","Player did not show rejected attempt feedback")


def canvas(d,app,name):
    key=("PLAYER_CLASSIC_CANVAS_"+name.upper()).encode()
    wait_mark(d,app,[],key)


def dimensions(d):
    dims=dual.display_viewport(d)
    if dims is None or dims[0]<=dims[1]:
        raise lab.Fail("Could not measure real landscape Player viewport")
    return dims


def main():
    if os.getenv("RUNNER_ENVIRONMENT")!="github-hosted" or os.getenv("MAKER_BT_CLASSIC_DISPOSABLE","")!="1":
        raise lab.Fail("Refusing this gate outside disposable CI")
    adb,apk_dir,work = sys.argv[1],Path(sys.argv[2]),Path(sys.argv[3])
    devices,apps,components=[],[],[]
    for role,serial in enumerate(("emulator-5558","emulator-5560")):
        role_dir=work/str(role)
        role_dir.mkdir()
        d=lab.Device(adb,serial,role_dir)
        path=apk_dir/f"role{role}"
        comp=(path/"component.txt").read_text().strip()
        if re.fullmatch(r"app\.gbamaker\.game\.g[0-9a-f]{16}/com\.gitsnup\.mgbaandroid\.DirectActivity", comp) is None:
            raise lab.Fail("Not a generated synthetic Player component")
        d.run("install","--no-streaming",str(path/f"link-role{role}-qa.apk"),seconds=65)
        devices.append(d)
        components.append(comp)
        apps.append(comp.split("/")[0])
    if apps[0]==apps[1]:
        raise lab.Fail("Generated synthetic Players must have distinct packages")
    errors=[dual.capture_error_events(d,app) for d,app in zip(devices,apps)]
    with ThreadPoolExecutor(max_workers=2) as pool:
        def prep(d):
            i=devices.index(d)
            d.run("shell","am","start","-n",components[i],seconds=25)
            dual.prepare_game_focus(d,apps[i],i,errors[i])
            canvas(d,apps[i],"blue")
            player_menu(d,apps[i])
            allow_nearby(d,apps[i])
        dual.wait_both(pool,devices,prep)
        print("Both generated Players reached the blue frame and used Android Nearby permission UI",flush=True)
        journey(*devices,*apps,False)
        for d,app in zip(devices,apps):
            if any(key in marks(d,app) for key in (b"PLAYER_CLASSIC_OWNER_STARTED",
                    b"PLAYER_CLASSIC_CANVAS_AMBER",b"PLAYER_CLASSIC_CANVAS_GREEN")):
                raise lab.Fail("Native owner or game advanced after explicit rejection")
        print("PASS generated Player: explicit visible reject kept both games at the blue gate",flush=True)
        journey(*devices,*apps,True)
        for gate,next_gate in (("blue","amber"),("amber","green")):
            print("Driving real Player A from "+gate+" to "+next_gate,flush=True)
            dims=dual.wait_both(pool,devices,dimensions)
            dual.wait_both(pool,devices,lambda d:dual.press_a(d,apps[devices.index(d)],dims[devices.index(d)]))
            print("Both A gestures submitted from "+gate,flush=True)
            dual.wait_both(pool,devices,lambda d:canvas(d,apps[devices.index(d)],next_gate))
        print("PASS generated Player Bluetooth: both games crossed blue/amber/green after consent (8 serial transfers)",flush=True)
        player_menu(devices[0],apps[0])
        tap(devices[0],apps[0],"Desconectar","Bluetooth owner disconnect unavailable")
        for d,app in zip(devices,apps):
            tap(d,app,"Menú del juego","Player toolbar unavailable after Bluetooth")
            tap(d,app,"Partidas","Player saves unavailable")
            tap(d,app,"Guardar rápido","Quick-save action stayed disabled after Bluetooth close")
        print("PASS generated Player Bluetooth: both quick-save actions restored after disconnect",flush=True)


def selftest():
    import types
    import xml.etree.ElementTree as ET
    from unittest.mock import patch
    app="app.gbamaker.game.g1234567890123456"
    xml=f"""<root><node package="{app}" text="Link Bluetooth experimental"/>
    <node package="{app}" class="android.widget.ListView">
    <node package="{app}" enabled="true" text="Anfitrión: crear invitación" bounds="[1,2][3,4]"/>
    </node></root>"""
    nodes=list(ET.fromstring(xml).iter("node"))
    action=dialog_list(nodes,app,"Link Bluetooth experimental","Anfitrión: crear invitación")
    assert action is not None and lab.center(action)==("2","3")
    assert dialog_list(nodes,app,"Link Wi-Fi experimental","Anfitrión: crear invitación") is None
    ui='<node package="%s" enabled="true" clickable="true" text="AUTORIZAR" bounds="[2,3][4,5]"/>'%app
    assert unique(pick(list(ET.fromstring(ui).iter("node")),app,"Autorizar")) is not None
    invite=b"CB1."+b"A"*43+b"."+b"B"*32
    calls=[]
    def adb(args,**kw):
        assert b"CB1." not in " ".join(args).encode()
        calls.append(args[-2])
        out=invite if "/system/bin/cat" in args else kw["input"] if "/system/bin/tee" in args else b""
        return types.SimpleNamespace(returncode=0,stdout=out,stderr=b"")
    d=types.SimpleNamespace(cmd=["adb","-s","emulator-5558"])
    with patch.object(subprocess,"run",adb):
        handoff(d,d,app,app)
    assert calls==["/system/bin/cat","/system/bin/rm","-p","/system/bin/tee"]
    print("PASS generated Player: actual-dialog selectors and invitation handoff keep the test code out of argv")


if __name__=="__main__":
    if sys.argv[1:] == ["--self-test"]:
        selftest()
        sys.exit(0)
    try:
        main()
    except lab.Fail as failure:
        # Do not serialize arbitrary ADB/helper errors to the workflow.
        detail=str(failure)
        if detail not in {"Could not measure real landscape Player viewport",
                          "Native owner or game advanced after explicit rejection"} and not re.fullmatch(
                 r"(Did not attest expected )?PLAYER_CLASSIC_[A-Z_]+",detail):
            detail="unclassified fixture stage"
        sys.exit("INCONCLUSIVE: "+detail)
    except (subprocess.SubprocessError, OSError, ValueError):
        # ADB/UI payloads are never rendered into workflow logs.
        sys.exit("INCONCLUSIVE: generated Player Bluetooth gate did not complete; see only fixed stage milestones.")
