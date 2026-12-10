#!/usr/bin/env python3
"""Verify two Android APKs on direct shared virtual Wi-Fi; no port forwarding."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import ipaddress
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

spec=importlib.util.spec_from_file_location("lab",Path(__file__).with_name("sdk-link-android.py"))
lab=importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
ROUTE=ipaddress.IPv4Network("10.0.2.0/24")
WIFI_SSID=b"AndroidWifi"


def wifi_status(raw,ssid=WIFI_SSID):
    lines={line.strip() for line in (raw or b"").splitlines()}
    enabled=b"Wifi is enabled" in lines
    associated=(b"Wifi is connected to "+ssid in lines or
                b'Wifi is connected to "'+ssid+b'"' in lines)
    return enabled, enabled and associated


def provision_wifi(device,role):
    def snapshot():
        return wifi_status(device.run("shell","cmd","wifi","status",seconds=5,optional=True))
    device.run("shell","svc","wifi","enable",seconds=7)
    lab.wait(f"shared_wifi_enabled: role {role} did not enable Wi-Fi",
             lambda:True if snapshot()[0] else None,24)
    if not snapshot()[1]:
        # Explicitly request the official emulator AP exactly once; this is
        # neither a fabricated IP nor an adb redirect.
        reply=device.run("shell","cmd","wifi","connect-network",WIFI_SSID.decode("ascii"),"open",
                         seconds=8,optional=True)
        if reply is None:
            raise lab.Fail(f"shared_wifi_associate: role {role} shell connect command unavailable")
    lab.wait(f"shared_wifi_associate: role {role} did not join AndroidWifi",
             lambda:True if snapshot()[1] else None,36)
    lab.step(f"PASS shared_wifi_associate: role {role} joined AndroidWifi")
    def dhcp():
        raw=device.run("shell","ip","-o","-4","addr","show","dev","wlan0",seconds=5,optional=True)
        if raw is None:
            return None
        try:
            return wifi_ip(raw)
        except lab.Fail:
            return None
    result=lab.wait(f"shared_wifi_dhcp: role {role} associated but did not obtain one usable WLAN IPv4",
                    dhcp,45)
    lab.step(f"PASS shared_wifi_dhcp: role {role} got a usable WLAN IPv4")
    return result


def wifi_ip(raw):
    choices=set()
    for value in re.findall(rb"\binet (\d+\.\d+\.\d+\.\d+)/\d+\b",raw):
        ip=ipaddress.IPv4Address(value.decode("ascii"))
        if ip in ROUTE and 16<=int(ip)-int(ROUTE.network_address)<255:
            choices.add(str(ip))
    if len(choices)!=1:
        raise lab.Fail("shared_wifi: expected a unique wlan0 address in the emulator LAN")
    return choices.pop()


def invite_from(nodes,app,host_ip):
    template=rf"gbalink1:{re.escape(host_ip)}:([1-9]\d{{0,4}}):[A-Za-z0-9_-]{{43}}:[A-Za-z0-9_-]{{32}}"
    matches=set()
    for n in nodes:
        if n.get("package")==app:
            text=n.get("text","")
            m=re.fullmatch(template,text,flags=re.ASCII)
            if m and int(m.group(1))<=65535:
                matches.add(text)
    if len(matches)==1:
        return matches.pop()
    return None


def click(device,app,label,seconds=24):
    node=lab.wait("required foreground button unavailable",
                  lambda:lab.find_node(device.dump(),app,label,actionable=True),seconds)
    device.tap(*lab.center(node))


def choose(device,app,ip,host):
    click(device,app,"Crear invitación" if host else "Pegar invitación")
    def dialog():
        nodes=device.dump()
        label="Copiar" if host else "Unirme"
        if lab.find_node(nodes,app,label,actionable=True) is not None:
            return nodes
        if lab.find_node(nodes,app,"Elige la IP de tu red local") is not None:
            network=lab.find_node(nodes,app,ip)
            if network is not None:
                device.tap(*lab.center(network))
        return None
    return lab.wait("network selection or invitation form unavailable",dialog,30)


def invitation_editor(nodes,app):
    # To type, we need the actual app-owned alert, one enabled editor, and
    # a genuine framework focus bit from a fresh hierarchy.
    if (lab.find_node(nodes,app,"Pega la invitación") is None or
        lab.find_node(nodes,app,"Unirme") is None):
        return None
    own=[n for n in nodes if n.get("package")==app and n.get("class")=="android.widget.EditText"]
    if len(own)!=1 or own[0].get("enabled")!="true":
        return None
    return own[0]


def editor_state(field,expected):
    if field is None:
        return "editor-unavailable"
    value=field.get("text","")
    if value==expected:
        return "exact"
    if value in ("","gbalink1:…"):
        return "empty-or-hint"
    if expected.startswith(value):
        return "partial"
    return "altered"


HELPER="app.gbamaker.linklabui"
HELPER_INPUT="files/guest-invite"
HELPER_RESULTS=frozenset({
    "LINK_HELPER_SET_EXACT","LINK_HELPER_ALREADY_EXACT","LINK_HELPER_BAD_TARGET","LINK_HELPER_BAD_INPUT",
    "LINK_HELPER_FORM_UNVERIFIED","LINK_HELPER_REFUSED_OVERWRITE","LINK_HELPER_SET_REFUSED",
    "LINK_HELPER_SET_NOT_VERIFIED","LINK_HELPER_RUNTIME_FAILURE",
})


def helper_result(raw):
    names=re.findall(rb"(?m)^INSTRUMENTATION_RESULT: link_lab_status=([A-Z_]+)[\r \t]*$",raw or b"")
    codes=re.findall(rb"(?m)^INSTRUMENTATION_CODE: (-?\d+)[\r \t]*$",raw or b"")
    if len(names)!=1 or len(codes)!=1:
        return "helper-status-unavailable",False
    name=names[0].decode("ascii")
    if name not in HELPER_RESULTS:
        return "helper-status-unavailable",False
    return name, codes[0]==b"-1" and name in ("LINK_HELPER_SET_EXACT","LINK_HELPER_ALREADY_EXACT")


def set_invitation_text(device,app,token):
    if lab.PACKAGE.fullmatch(app) is None:
        raise lab.Fail("guest: refusing helper for non-fixture target")
    # launch argv discloses only the non-secret package; invitation bytes go
    # exclusively to stdin of adb/run-as, into the test helper's private file.
    stage=f"run-as {HELPER} sh -c 'umask 077; mkdir -p files && cat > {HELPER_INPUT}'"
    cleanup=f"run-as {HELPER} rm -f {HELPER_INPUT}"
    try:
        device.run("shell","-T",stage,private=token.encode("ascii"),seconds=10)
        raw=device.run("shell","am","instrument","-w","-r","-e","guest",app,
                       f"{HELPER}/.GuestEditInstrumentation",seconds=20,optional=True)
        status,ok=helper_result(raw)
        if not ok:
            raise lab.Fail("guest accessibility editor helper: "+status)
        lab.step("PASS dual_invite_edit_helper: exact guest EditText set and re-read by accessibility")
    finally:
        device.run("shell","-T",cleanup,seconds=6,optional=True)


def enter(device,app,token):
    ime_label="unknown"
    def ime():
        nonlocal ime_label
        state=lab.ime_state(device.run("shell","dumpsys","input_method",seconds=5,optional=True))
        ime_label={True:"shown",False:"hidden",None:"unknown"}[state]
        return state
    def diagnose():
        nodes=device.dump()
        eligible=lab.find_node(nodes,app,"Unirme",actionable=True)
        button=("actionable" if eligible is not None else
                "not-actionable" if lab.find_node(nodes,app,"Unirme") is not None else
                "missing" if nodes else "tree-unavailable")
        field=invitation_editor(nodes,app)
        focused=field is not None and field.get("focused")=="true"
        return (f"focus={active_focus(device,app)} ime={ime_label} positive-button={button} "
                f"editor-focused={focused} editor-state={editor_state(field,token)}")
    def checked():
        nodes=device.dump()
        if not lab.same_input(nodes,app,token):
            return None
        return lab.find_node(nodes,app,"Unirme",actionable=True)
    try:
        field=lab.wait("guest: exact app invitation editor unavailable",
                       lambda:invitation_editor(device.dump(),app),15)
        if editor_state(field,token)!="empty-or-hint":
            raise lab.Fail("guest: invitation editor was not initially empty")
        device.tap(*lab.center(field))
        def focused_editor():
            node=invitation_editor(device.dump(),app)
            return node if node is not None and node.get("focused")=="true" else None
        lab.wait("guest: exact editable invitation field never got input focus",focused_editor,18)
        lab.step("PASS dual_invite_focus: app-owned invitation editor has input focus")
        # Observe IME independently of whether text injection is successful.
        ime()
        set_invitation_text(device,app,token)
        lab.wait("guest: exact invitation and actionable button not verified",checked,20)
        initial=lab.wait("guest: could not confirm the Android IME state",ime,12)
        if initial is True:
            device.run("shell","input","keyevent","4")
            lab.wait("guest: keyboard did not close",lambda:True if ime() is False else None,12)
        button=lab.wait("guest: exact invitation or positive button unavailable after IME check",checked,15)
        focus=active_focus(device,app)
        if focus not in ("game","app-window","unknown"):
            raise lab.Fail("guest: another window still owns input focus")
        lab.step(f"PASS dual_invite_input: invitation rechecked, IME hidden, actionable positive button; focus={focus}")
        device.tap(*lab.center(button))
        def submitted():
            made=phases(device)
            if "INVITE_REJECTED" in made:
                raise lab.Fail("guest: application rejected the exact invitation")
            return True if "SUBMIT" in made and "INVITE_PARSED" in made else None
        lab.wait("guest: positive tap was not handled by the real invitation listener",submitted,18)
        lab.step("PASS dual_invite_submit: guest app listener accepted the invitation")
    except lab.Fail:
        lab.step("INFO dual guest invitation: "+diagnose())
        raise


def focus_kind(raw,app):
    # WindowManager can include inactive displays with null focus. Only
    # one exact non-null window identity may authorize system-UI dismissal.
    windows=set(re.findall(rb"(?m)^[ \t]*mCurrentFocus=Window\{[^\r\n{}]*? u\d+ ([^\r\n{}]+)\}[ \t]*\r?$",
                           raw or b""))
    if len(windows)!=1:
        return "unknown"
    name=windows.pop().decode("ascii",errors="replace")
    if name=="ImmersiveModeConfirmation":
        return "immersive-confirmation"
    if name in (app+"/com.gitsnup.mgbaandroid.DirectActivity",app+"/.DirectActivity"):
        return "game"
    if name.startswith(app+"/"):
        return "app-window"
    if name.startswith(("com.android.systemui/","com.google.android.permissioncontroller/",
                        "com.android.permissioncontroller/","com.android.settings/")):
        return "system-window"
    if name.startswith(("com.google.android.inputmethod.latin/","com.android.inputmethod.latin/")):
        return "keyboard"
    if name in ("Keyguard","StatusBar","NotificationShade"):
        return "system-window"
    return "other-window"


def active_focus(device,app):
    for section in (("windows",),("displays",),()):
        raw=device.run("shell","dumpsys","window",*section,seconds=4,optional=True)
        state=focus_kind(raw,app)
        if state!="unknown":
            return state
    return "unknown"


def resumed_game(raw,app):
    names=set(re.findall(rb"(?m)^[ \t]*(?:topResumedActivity|mResumedActivity)[ \t]*[:=][ \t]*"
                         rb"ActivityRecord\{[^\r\n{}]*? u\d+ ([^\s}]+)",raw or b""))
    if len(names)!=1:
        return False
    name=names.pop().decode("ascii",errors="replace")
    return name in (app+"/com.gitsnup.mgbaandroid.DirectActivity",app+"/.DirectActivity")


def display_viewport(device):
    # Ask the compositor, never infer from a virtual accessibility node.
    raw=device.run("exec-out","screencap","-p",seconds=6,optional=True)
    if raw is not None:
        try:
            return lab.png.viewport(raw)
        except ValueError:
            pass
    return device.color(lab.png.viewport)


def fullscreen_prompt(nodes,viewport):
    if viewport is None or viewport[0]<=viewport[1]:
        return None
    w,h=viewport
    matches=[]
    for n in nodes:
        if not (n.get("package") in ("android","com.android.systemui") and
                n.get("resource-id")=="android:id/ok" and
                n.get("class")=="android.widget.Button" and
                n.get("enabled")=="true" and n.get("clickable")=="true"):
            continue
        m=lab.BOUNDS.fullmatch(n.get("bounds",""))
        if m is None:
            continue
        x1,y1,x2,y2=map(int,m.groups())
        if 0<=x1<x2<=w and 0<=y1<y2<=h:
            matches.append(n)
    return matches[0] if len(matches)==1 else None


def open_android_link_menu(device,app,role,seconds=70):
    dismissed=False
    toolbar_taps=0
    details=("unknown","empty")
    def probe():
        nonlocal dismissed,toolbar_taps,details
        nodes=device.dump()
        focus=active_focus(device,app)
        own=any(n.get("package")==app for n in nodes)
        details=(focus,"app" if own else "foreign" if nodes else "empty")
        if focus=="immersive-confirmation":
            if dismissed:
                return None
            prompt=fullscreen_prompt(nodes,display_viewport(device))
            if (prompt is not None and
                resumed_game(device.run("shell","dumpsys","activity","activities",seconds=6,optional=True),app) and
                active_focus(device,app)=="immersive-confirmation"):
                device.tap(*lab.center(prompt))
                dismissed=True
                lab.step(f"PASS dual_system_prompt: role {role} confirmed exact Android fullscreen tutorial")
            return None
        # A known different focused window is never acted on; a fresh
        # exact app-owned actionable node is allowed if WM dumps are absent.
        if focus not in ("game","app-window","unknown"):
            return None
        link=lab.find_node(nodes,app,"Cable Link","Link",actionable=True)
        if link is not None:
            return link
        if lab.find_node(nodes,app,"Cerrar menú del juego") is not None:
            return None
        toolbar=lab.find_node(nodes,app,"Menú del juego",actionable=True)
        if toolbar is not None and toolbar_taps<3:
            device.tap(*lab.center(toolbar))
            toolbar_taps+=1
        return None
    try:
        return lab.wait(f"dual_menu: role {role} did not expose the exact actionable Link control",probe,seconds)
    except lab.Fail:
        lab.step(f"INFO dual_menu role {role}: focus={details[0]} ui={details[1]} "
                 f"toolbar-taps={toolbar_taps} fullscreen-confirmed={dismissed}")
        raise


def color_kind(sample):
    if sample is None:
        return "unavailable"
    w,h,(r,g,b)=sample
    if w<=h:
        return "portrait"
    if b>200 and max(r,g)<60:
        return "blue"
    if min(r,g)>200 and b<60:
        return "amber"
    if g>200 and max(r,b)<60:
        return "green"
    if r>200 and max(g,b)<60:
        return "red"
    if max(r,g,b)<60:
        return "dark"
    return "other-color"


BLUE="FIXTURE_BLUE_IN_CANVAS"
AMBER="FIXTURE_AMBER_IN_CANVAS"
GREEN="FIXTURE_GREEN_IN_CANVAS"
RED="FIXTURE_RED_IN_CANVAS"


def canvas_progress(seen,required):
    if RED in seen:
        raise lab.Fail("authored game fixture reported a serial error")
    remaining=iter(seen)
    return all(any(actual==want for actual in remaining) for want in required)


def require_canvas(device,role,required):
    return lab.wait(f"dual_canvas: role {role} did not reach ordered {required[-1]}",
                    lambda:True if canvas_progress(phases(device),required) else None,45)


def external_frame(device,role,app,expected):
    sample=device.color(lab.png.fixture)
    if sample is not None and sample[2]==expected:
        lab.step(f"PASS external_visual: role {role} screenshot matched {expected}")
    else:
        raw=device.run("shell","dumpsys","window","windows",seconds=6,optional=True)
        signature=sample[2] if sample is not None else "unavailable"
        dims=f"{sample[0]}x{sample[1]}" if sample is not None else "unknown"
        lab.step(f"UNVERIFIED external_visual: role {role} {expected}; focus={focus_kind(raw,app)} "
                 f"capture={device.capture_state} dimensions={dims} signature={signature}")
    if sample is not None and sample[0]>sample[1]:
        return sample[:2]
    viewport=display_viewport(device)
    return viewport if viewport is not None and viewport[0]>viewport[1] else None


def foreground_controls(device,app):
    # Use the real virtual accessibility toolbar in the foreground game;
    # neither a compositor color nor a network dialog is proof of input focus.
    def controls():
        nodes=device.dump()
        if any(lab.find_node(nodes,app,text) is not None for text in
               ("Preparando Link local","¿Aceptar al invitado?","Pega la invitación","Cerrar menú del juego")):
            return None
        return lab.find_node(nodes,app,"Menú del juego",actionable=True)
    return lab.wait("dual_input: accessible game controls not foreground",controls,22)


def approve_host(device,app):
    def approval():
        nodes=device.dump()
        if lab.find_node(nodes,app,"¿Aceptar al invitado?") is None:
            return None
        return lab.find_node(nodes,app,"Aceptar",actionable=True)
    d=lab.wait("dual_approval: host did not show the exact guest approval dialog",approval,30)
    device.tap(*lab.center(d))


def wait_both(pool,devices,probe):
    work=[pool.submit(probe,d) for d in devices]
    return [f.result() for f in work]


def press_a(device,app,dimensions):
    foreground_controls(device,app)
    if dimensions is None:
        raise lab.Fail("dual_input: did not obtain landscape display geometry for a real A gesture")
    # Fresh default A center from the real Player PadSettings/PadLayout.
    # A 160 ms stationary gesture spans frames, unlike a zero-duration key tap.
    w,h=dimensions
    x,y=str(round(.83*w)),str(round(.67*h))
    device.run("shell","input","swipe",x,y,x,y,"160")


def phases(device):
    return lab.safe_link_phases(device.run("logcat","-d","-v","raw","-s","MakerLinkLab:I",
                                           seconds=5,optional=True))


def verify_disconnect(pool,devices,apps,authenticated_rounds):
    host,guest=devices
    # Use the real guest Link menu to request the closure, not a socket hack.
    guest.tap(*lab.center(open_android_link_menu(guest,apps[1],1)))
    click(guest,apps[1],"Desconectar",24)
    expected=(("PEER_CABLE_FELL_BACK_SOLO",),("USER_LINK_DISCONNECT","LOCAL_CABLE_OWNER_STOPPED"))
    wait_both(pool,devices,lambda d:require_canvas(d,devices.index(d),
               authenticated_rounds+expected[devices.index(d)]))
    for role,(device,app) in enumerate(zip(devices,apps)):
        device.tap(*lab.center(open_android_link_menu(device,app,role)))
        def idle():
            snap=device.dump()
            return True if (lab.find_node(snap,app,"Crear invitación",actionable=True) is not None and
                            lab.find_node(snap,app,"Pegar invitación",actionable=True) is not None and
                            lab.find_node(snap,app,"Desconectar") is None) else None
        lab.wait(f"role {role} did not return to the unpaired invitation menu",idle,25)
    lab.step("PASS dual_unlink: real guest disconnect; host resumed solo and both can start fresh invitations")


def run(args):
    if args.host_serial==args.guest_serial:
        raise lab.Fail("two different disposable AVDs are required")
    with tempfile.TemporaryDirectory(dir=args.private,prefix="link-dual-ui-") as root:
        root=Path(root)
        devices=[]
        apps=[]
        endpoint_paths=[args.materials/"player-host",args.materials/"player"]
        for role,serial in enumerate((args.host_serial,args.guest_serial)):
            p=root/str(role)
            p.mkdir()
            devices.append(lab.Device(args.adb,serial,p))
        if any(d.run("shell","getprop","ro.kernel.qemu").strip()!=b"1" for d in devices):
            raise lab.Fail("refusing anything other than two disposable SDK emulators")
        try:
            with ThreadPoolExecutor(max_workers=2) as network:
                requests=[network.submit(provision_wifi,d,i) for i,d in enumerate(devices)]
                ips=[job.result() for job in requests]
            if ips[0]==ips[1]:
                raise lab.Fail("shared_wifi: isolated/duplicate AVD WLAN addresses; no direct test")
            for role,(d,path) in enumerate(zip(devices,endpoint_paths)):
                apk=path/f"link-role{role}-qa.apk"
                app,component=lab.apk_gate(apk,path/"component.txt",args.materials/"peer",role)
                apps.append(app)
                d.run("shell","settings","put","secure","show_ime_with_hard_keyboard","1")
                d.run("install","--no-streaming",str(apk),seconds=75)
                if role==1:
                    helper=args.materials/"ui-helper/linklab-ui.apk"
                    if not helper.is_file():
                        raise lab.Fail("missing separately signed disposable UiAutomation helper")
                    d.run("install","-t","--no-streaming",str(helper),seconds=65)
                d.run("shell","am","start","-n",component,seconds=25)
            if apps[0]==apps[1]:
                raise lab.Fail("the two exact role APKs did not produce distinct packages")
            lab.step("PASS shared_wifi: distinct AVD WLAN IPs; no redirect, relay or invitation rewrite")
            with ThreadPoolExecutor(max_workers=2) as pool:
                wait_both(pool,devices,lambda d:require_canvas(d,devices.index(d),(BLUE,)))
                lab.step("PASS dual_blue_canvas: both distinct role fixtures drew the exact blue A gate")
                blue=wait_both(pool,devices,
                               lambda d:external_frame(d,devices.index(d),apps[devices.index(d)],"blue"))
                for role,(d,app) in enumerate(zip(devices,apps)):
                    d.tap(*lab.center(open_android_link_menu(d,app,role)))
                lab.step("PASS dual_ui: tapped exact actionable Link controls in both apps")
                h,g=devices
                choose(g,apps[1],ips[1],False)
                hnodes=choose(h,apps[0],ips[0],True)
                token=invite_from(hnodes,apps[0],ips[0])
                if token is None:
                    raise lab.Fail("host: invitation did not identify the host's WLAN address")
                enter(g,apps[1],token)
                del token,hnodes
                approve_host(h,apps[0])
                wait_both(pool,devices,lambda d:lab.wait("dual_tls: not both Android app peers paired",
                       lambda:True if "APP_PAIRED" in phases(d) else None,40))
                guest_phases=phases(g)
                if not all(x in guest_phases for x in ("TCP_CONNECTED","TLS_VERIFIED","HOST_APPROVED")):
                    raise lab.Fail("dual_tls: missing guest app wire milestones")
                lab.step("PASS dual_tls: guest Android reached host Android directly over WLAN and both paired")
                authenticated=(BLUE,"APP_PAIRED")
                wait_both(pool,devices,lambda d:press_a(d,apps[devices.index(d)],blue[devices.index(d)]))
                wait_both(pool,devices,lambda d:require_canvas(d,devices.index(d),authenticated+(AMBER,)))
                lab.step("PASS dual_round_one: both Android games validated four serial exchanges and re-entered")
                amber=wait_both(pool,devices,
                                lambda d:external_frame(d,devices.index(d),apps[devices.index(d)],"amber"))
                wait_both(pool,devices,lambda d:press_a(d,apps[devices.index(d)],amber[devices.index(d)]))
                wait_both(pool,devices,lambda d:require_canvas(d,devices.index(d),authenticated+(AMBER,GREEN)))
                wait_both(pool,devices,
                          lambda d:external_frame(d,devices.index(d),apps[devices.index(d)],"green"))
                lab.step("PASS TWO ANDROID APK LINK: exact Canvas gates and eight authenticated serial transactions in two rounds; see external_visual separately")
                if args.verify_disconnect:
                    verify_disconnect(pool,devices,apps,authenticated+(AMBER,GREEN))

        finally:
            for i,d in enumerate(devices):
                lab.step(f"Android Link role {i} phases: "+(" > ".join(phases(d)) or "(none)"))
            devices[1].run("uninstall",HELPER,seconds=8,optional=True)


if __name__=="__main__":
    p=argparse.ArgumentParser()
    for name in ("adb","host-serial","guest-serial"):
        p.add_argument("--"+name,required=True)
    for name in ("materials","private"):
        p.add_argument("--"+name,required=True,type=Path)
    p.add_argument("--verify-disconnect",action="store_true")
    try:
        run(p.parse_args())
    except (lab.Fail,OSError,ValueError,zipfile.BadZipFile,subprocess.TimeoutExpired) as exc:
        print("FAIL "+(str(exc) if isinstance(exc,lab.Fail) else "local dual fixture/ADB preflight error"),
              file=sys.stderr)
        sys.exit(1)
