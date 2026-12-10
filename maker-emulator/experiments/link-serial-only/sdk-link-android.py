#!/usr/bin/env python3
"""Disposable single SDK AVD gate; no third-party Python packages or uploads."""
import argparse
from contextlib import ExitStack
import hashlib
import importlib.util
import os
from pathlib import Path
import re
import socket
import subprocess
import sys
import tempfile
import threading
import time
import xml.etree.ElementTree as ET
import zipfile
import zlib

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("maker_link_png", HERE/"sdk-link-png.py")
png = importlib.util.module_from_spec(spec)
spec.loader.exec_module(png)
PACKAGE = re.compile(r"app\.gbamaker\.game\.g[0-9a-f]{16}")
INVITE = re.compile(r"gbalink1:10\.0\.2\.2:[1-9][0-9]{0,4}:[A-Za-z0-9_-]{43}:[A-Za-z0-9_-]{32}")
BOUNDS = re.compile(r"\[(\d+),(\d+)]\[(\d+),(\d+)]")


PHASES = frozenset((
    b"SUBMIT",b"INVITE_PARSED",b"INVITE_REJECTED",b"ATTEMPT_BUSY",b"ATTEMPT_STARTED",
    b"WORKER_STARTED",b"WORKER_FAILED",b"APP_PAIRED",b"NETWORK_SOCKET_BEGIN",
    b"NETWORK_SOCKET_READY",b"TCP_CONNECT_BEGIN",b"TCP_CONNECTED",b"TLS_BEGIN",
    b"TLS_VERIFIED",b"TOKEN_SENT",b"HOST_APPROVED",b"APP_READY",
    b"PLAYER_MENU_OPEN",b"LINK_MENU_OPEN",b"JOIN_FORM_OPEN",b"APP_RESUMED",
    b"CORE_OPEN",b"FIRST_CORE_FRAME",b"FIRST_CORE_BLUE",b"FIRST_CANVAS_FRAME",b"FIXTURE_BLUE_IN_CANVAS",
    b"FIXTURE_AMBER_IN_CANVAS",b"FIXTURE_GREEN_IN_CANVAS",b"FIXTURE_RED_IN_CANVAS",
    b"HOST_BOUND",b"HOST_TCP_ACCEPTED",b"HOST_REMOTE_LOCAL",b"HOST_REMOTE_NOT_LOCAL",
    b"HOST_TLS_BEGIN",b"HOST_TLS_VERIFIED",b"HOST_KEY_RSA",b"HOST_KEY_EC",b"HOST_KEY_OTHER_TYPE",
    b"HOST_CERT_SELECTED",b"HOST_PRIVATE_KEY_SELECTED",b"HOST_TOKEN_ACCEPTED",b"HOST_TOKEN_REJECTED",
    b"USER_LINK_DISCONNECT",b"LOCAL_CABLE_OWNER_STOPPED",b"PEER_CABLE_FELL_BACK_SOLO",
    b"APP_PAUSED",b"LOCAL_CABLE_OWNER_STARTED",b"HOST_KEY_ALIAS_REMOVED",
    b"LAN_CONSENT_SHOWN",b"LAN_CONSENT_GRANTED",b"LAN_CONSENT_REVOKED",
    b"USER_INVITE_CANCEL",b"USER_INVITE_REJECT",b"QUICK_STATE_PERSISTED",b"QUICK_STATE_RELOADED",
    b"GUEST_TRUST_CHECK",b"GUEST_PIN_VERIFIED",b"GUEST_PIN_MISMATCH",
))


TLS_FAILURES=frozenset(
    side+reason for side in (b"HOST_FAILURE_",b"GUEST_FAILURE_") for reason in
    (b"CERT_EXPIRED",b"CERT_NOT_YET_VALID",b"CERT",b"KEY",b"SIGNATURE",
     b"TIMEOUT",b"CONNECT",b"EOF",b"NO_CERT",b"SIGNATURE_SCHEME",
     b"PROTOCOL",b"HANDSHAKE",b"TLS",b"OTHER")
)


def safe_link_phases(raw,unique=True):
    # Wholesale logcat is intentionally forbidden; accept only complete authored lines.
    events=[line.decode("ascii") for line in (raw or b"").splitlines() if line in PHASES or line in TLS_FAILURES]
    return list(dict.fromkeys(events)) if unique else events


class Fail(RuntimeError):
    pass


def step(name):
    print(name, flush=True)


def wait(label, probe, seconds):
    until = time.monotonic()+seconds
    while time.monotonic()<until:
        result = probe()
        # XML leaf elements are falsey on older Python versions.
        if result is not None:
            return result
        time.sleep(.18)
    raise Fail(label)


def open_link_menu(device, app, seconds=38):
    taps = 0

    def probe():
        nonlocal taps
        nodes=device.dump()
        link=find_node(nodes,app,"Cable Link","Link",actionable=True)
        if link is not None:
            return link
        # The dialog and Canvas share a label; the dialog close button is
        # disjoint. Never toggle the toolbar while a menu is already present.
        if find_node(nodes,app,"Cerrar menú del juego") is not None:
            return None
        toolbar=find_node(nodes,app,"Menú del juego",actionable=True)
        if toolbar is not None and taps<3:
            try:
                target=center(toolbar)
            except Fail:
                return None
            device.tap(*target)
            taps+=1
        return None

    return wait("link_menu: player toolbar did not expose an actionable Link button",probe,seconds)



def consent_button(nodes,app,label):
    if find_node(nodes,app,"Link Wi‑Fi experimental") is None:
        return None
    if any(find_node(nodes,app,n) is not None for n in ("Crear invitación","Pegar invitación")):
        return None
    return find_node(nodes,app,label,actionable=True)


MENU_TITLE="Cable Link por red local"
MANUAL=("Crear invitación","Pegar invitación")
NEARBY=("Buscar personas","Mostrarme disponible")+MANUAL
DISABLE="Desactivar Link"
MENU_UNSAFE=("Desconectar","Link Wi‑Fi experimental","Pega la invitación","¿Aceptar al invitado?")

def link_controls(nodes,app):
    def matches(label,fold=False):
        return [n for n in nodes if n.get("package")==app and
                (n.get("text","").casefold()==label.casefold() if fold else n.get("text")==label)]
    def button(label):
        found=matches(label,fold=True)
        if len(found)!=1:return None
        n=found[0]
        return n if n.get("clickable")=="true" and n.get("enabled")=="true" else None
    if len(matches(MENU_TITLE))!=1 or any(matches(label) for label in MENU_UNSAFE):return None
    disable=button(DISABLE)
    if disable is None:return None
    lists=[n for n in nodes if n.get("package")==app and n.get("class")=="android.widget.ListView"]
    if not lists and not any(matches(label) for label in NEARBY[:2]):
        controls={label:button(label) for label in MANUAL}
        if any(node is None for node in controls.values()):return None
    else:
        if len(lists)!=1 or button("Volver") is None:return None
        container=lists[0]
        controls={}
        for label in NEARBY:
            found=matches(label)
            if len(found)!=1:return None
            row=found[0]
            if row.get("enabled")!="true" or not any(n is row for n in container.iter("node")):return None
            try:center(row)
            except Fail:return None
            controls[label]=row
    controls[DISABLE]=disable
    return controls


def idle_link(nodes,app):
    return link_controls(nodes,app) is not None


def activate_link(device,app,idle=None):
    if idle is None:idle=lambda nodes:idle_link(nodes,app)
    button=wait("opt-in: exact experimental Link consent dialog unavailable",
                lambda:consent_button(device.dump(),app,"Activar para este juego"),25)
    device.tap(*center(button))
    wait("opt-in: idle Link actions did not appear after consent",
         lambda:True if idle(device.dump()) else None,25)


def center(node):
    m = BOUNDS.fullmatch(node.get("bounds", ""))
    if not m:
        raise Fail("UI control has no valid bounds")
    x1, y1, x2, y2 = map(int, m.groups())
    if x1>=x2 or y1>=y2:
        raise Fail("UI control is not visible")
    return (str((x1+x2)//2),str((y1+y2)//2))


def find_node(nodes, app, *labels, actionable=False):
    return next((n for n in nodes if n.get("package")==app and
                 (n.get("text") in labels or n.get("content-desc") in labels) and
                 (not actionable or (n.get("clickable")=="true" and n.get("enabled")=="true"))),None)


def ime_state(dump):
    # Never log raw dumpsys: other sections can include editor text.
    # API 28's InputMethodManagerService writes four flags on one line.
    legacy=re.findall(rb"(?m)^[ \t]*mShowRequested=(?:true|false) "
                      rb"mShowExplicitlyRequested=(?:true|false) "
                      rb"mShowForced=(?:true|false) mInputShown=(true|false)[ \t]*\r?$",
                      dump or b"")
    # API 35's ImeVisibilityStateComputer writes an equally indented block.
    # Anchor all three lines so a standalone/stale mInputShown is not proof.
    modern=re.findall(rb"(?m)^([ \t]*)mRequestedShowExplicitly=(?:true|false) "
                      rb"mShowForced=(?:true|false)[ \t]*\r?\n"
                      rb"\1mImeHiddenByDisplayPolicy=(?:true|false)[ \t]*\r?\n"
                      rb"\1mInputShown=(true|false)[ \t]*\r?$",dump or b"")
    states=legacy+[state for _,state in modern]
    return None if len(states)!=1 else states[0]==b"true"


def same_input(nodes, app, expected):
    fields = [x for x in nodes if x.get("package")==app and x.get("class")=="android.widget.EditText"]
    return len(fields)==1 and fields[0].get("text")==expected


def apk_gate(apk, component_path, peer, role=1):
    if role not in (0,1):
        raise Fail("unrecognized authored Link role")
    expected = (peer/f"link-a-role{role}.gba").read_bytes()
    app, slash, cls = component_path.read_text().strip().partition("/")
    if not PACKAGE.fullmatch(app) or not slash or cls!="com.gitsnup.mgbaandroid.DirectActivity":
        raise Fail("unexpected component for an authored Link fixture")
    if not app.endswith(hashlib.sha256(expected).hexdigest()[:16]):
        raise Fail("component does not bind the exact authored role bytes")
    with zipfile.ZipFile(apk) as image:
        games = [n for n in image.namelist() if n.lower().endswith((".gba",".agb",".gb",".gbc",".sav",".key",".p12",".jks",".pem",".keystore",".state"))]
        if games!=["assets/game.gba"] or image.getinfo(games[0]).file_size!=len(expected) or image.read(games[0])!=expected:
            raise Fail("APK must contain only the exact authored role fixture, no save/key")
    return app, app+"/"+cls


class Device:
    def __init__(self, adb, serial, work):
        self.cmd = [adb,"-s",serial]
        self.work = work
        self.xml = "/data/local/tmp/maker-kvm-link-ui.xml"
        self.pic = "/data/local/tmp/maker-kvm-link.png"
        self.capture_state = "not-requested"
    def run(self,*args,seconds=12,private=None,optional=False):
        try:
            out = subprocess.run(self.cmd+list(args),input=private,stdin=subprocess.DEVNULL if private is None else None,
                                 stdout=subprocess.PIPE,stderr=subprocess.PIPE,timeout=seconds)
            if out.returncode and not optional:
                raise Fail("ADB command failed (private command details omitted)")
            return out.stdout if not out.returncode else None
        except subprocess.TimeoutExpired:
            if not optional:
                raise Fail("ADB command timed out (private command details omitted)") from None
            return None
    def dump(self):
        path=self.work/"ui.xml"
        try:
            path.unlink(missing_ok=True)
            if self.run("shell","uiautomator","dump",self.xml,seconds=8,optional=True) is None:
                return []
            if self.run("pull",self.xml,str(path),seconds=5,optional=True) is None:
                return []
            return list(ET.parse(path).getroot().iter("node"))
        except (OSError,ET.ParseError):
            return []
        finally:
            path.unlink(missing_ok=True)
            self.run("shell","rm","-f",self.xml,seconds=5,optional=True)
    def color(self,sampler=png.sample):
        path=self.work/"frame.png"
        try:
            self.capture_state="no-screencap"
            path.unlink(missing_ok=True)
            if self.run("shell","screencap","-p",self.pic,seconds=8,optional=True) is None:
                return None
            self.capture_state="no-pull"
            if self.run("pull",self.pic,str(path),seconds=6,optional=True) is None:
                return None
            self.capture_state="decode-error"
            result=sampler(path.read_bytes())
            self.capture_state="decoded"
            return result
        except (OSError,ValueError,zlib.error):
            return None
    def tap(self,*coords):
        self.run("shell","input","tap",*coords)


def route_probe(d,binary=None):
    # Not the Link listener and does not see invitations. This shell probe
    # does not claim that Android's selected NetworkSocketFactory agrees.
    marker=b"MAKER_SDK_LINK_ROUTE"
    with socket.socket() as listener:
        listener.bind(("127.0.0.1",0))
        listener.listen(1)
        listener.settimeout(6)
        p=listener.getsockname()[1]
        accepted=[]
        def serve():
            try:
                conn,_=listener.accept()
                with conn:
                    conn.sendall(marker+b"\n")
                    accepted.append(True)
            except OSError:
                pass
        t=threading.Thread(target=serve,daemon=True)
        t.start()
        path="/data/local/tmp/maker-sdk-link-route"
        if binary is not None and binary.is_file():
            try:
                d.run("push",str(binary),path,seconds=8)
                d.run("shell","chmod","700",path)
                out=d.run("shell",path,str(p),seconds=7,optional=True)
            finally:
                d.run("shell","rm","-f",path,optional=True)
        else:
            out=d.run("shell","toybox","nc","-w","4","10.0.2.2",str(p),seconds=7,optional=True)
        t.join(timeout=7)
        if not accepted or out is None or marker not in out:
            raise Fail("route_preflight: adb shell did not reach desktop SDK loopback; cannot infer app TLS behavior")
    step("PASS route_preflight: Android shell reached SDK loopback, app-specific TLS still untested")


def report_phases(device):
    raw=device.run("logcat","-d","-v","raw","-s","MakerLinkLab:I",seconds=5,optional=True)
    phases=safe_link_phases(raw)
    fallback="(logcat unavailable)" if raw is None else "(no known phase)"
    step("Android Link phases: "+(" > ".join(phases) if phases else fallback))


def run(args):
    apk=args.player/"link-role1-qa.apk"
    app,component=apk_gate(apk,args.player/"component.txt",args.peer)
    with tempfile.TemporaryDirectory(dir=args.private,prefix="link-ui-") as td, ExitStack() as diagnostics:
        work=Path(td)
        d=Device(args.adb,args.serial,work)
        if d.run("shell","getprop","ro.kernel.qemu").strip()!=b"1":
            raise Fail("refusing anything other than a disposable SDK emulator")
        diagnostics.callback(report_phases,d)
        route_probe(d,args.peer/"sdk-link-route")
        d.run("shell","settings","put","secure","show_ime_with_hard_keyboard","1")
        d.run("install","--no-streaming",str(apk),seconds=65)
        d.run("shell","am","start","-n",component,seconds=18)
        step("PASS Android APK installed/launched: exact authored ROM, no private cartridge")
        def color_mode(name):
            value=d.color()
            if value is None:
                return None
            w,h,(r,g,b)=value
            if w<=h:
                return None
            good = b>200 and r<60 and g<60 if name=="blue" else (
                r>200 and g>200 and b<60 if name=="amber" else g>200 and r<60 and b<60)
            return (w,h) if good else None
        wait("fixture_blue: no complete landscape blue frame",lambda:color_mode("blue"),35)
        step("PASS fixture_blue: Android native Player rendered the first A gate")
        def node(nodes,*labels):
            return find_node(nodes,app,*labels)
        d.tap(*center(open_link_menu(d,app)))
        activate_link(d,app)
        d.tap(*center(wait("invite_menu: paste invitation missing",lambda:(link_controls(d.dump(),app) or {}).get("Pegar invitación"),12)))
        def invitation_dialog():
            nodes=d.dump()
            if node(nodes,"Unirme") is not None:
                return nodes
            # Choosing an interface is only needed if multiple approved
            # IPv4 Wi-Fi/Ethernet networks are offered by the lab AVD.
            dialog=node(nodes,"Elige la IP de tu red local")
            if dialog is not None:
                local=next((n for n in nodes if n.get("package")==app and
                            re.fullmatch(r"10\.0\.2\.(15|16)",n.get("text",""))),None)
                if local is not None:
                    d.tap(*center(local))
            return None
        nodes=wait("invite_dialog: no Android EditText/Unirme",invitation_dialog,18)
        field=next((n for n in nodes if n.get("package")==app and n.get("class")=="android.widget.EditText"),None)
        if field is None:
            raise Fail("invite_dialog: no app invitation text field")
        host=args.peer/"host"
        host.mkdir(mode=0o700)
        (host/"cart.gba").write_bytes((args.peer/"link-a-role0.gba").read_bytes())
        keytool=os.environ.get("KEYTOOL","keytool")
        completed=subprocess.run([keytool,"-genkeypair","-keyalg","RSA","-keysize","2048","-alias","test",
                                  "-dname","CN=EphemeralMakerAVDFixture","-validity","1","-storetype","PKCS12",
                                  "-keystore",str(host/"lab-key.p12"),"-storepass","lab-only-password"],
                                 stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=20)
        if completed.returncode:
            raise Fail("host_invitation: ephemeral fixture signing identity failed")
        with (args.private/"desktop-peer.log").open("wb") as log:
            p=subprocess.Popen([os.environ.get("JAVA_BIN","java"),"-ea","-cp",str(args.peer),
                                "com.gitsnup.mgbaandroid.DirectLinkFixturePeer",str(args.peer),str(host),"listen-sdk"],
                               stdin=subprocess.DEVNULL,stdout=log,stderr=subprocess.STDOUT,
                               start_new_session=True)
            try:
                def read_code():
                    try: value=(host/"invite.txt").read_text().strip()
                    except OSError: return None
                    return value if INVITE.fullmatch(value) else None
                token=wait("host_invitation: private SDK invite did not start",read_code,18)
                d.tap(*center(field))
                # Don't put the invitation on the runner's adb command line.
                d.run("shell","sh","-s",private=("input text '"+token+"'\n").encode())
                def checked_submit():
                    live=d.dump()
                    return find_node(live,app,"Unirme",actionable=True) if same_input(live,app,token) else None
                checked=wait("invite_input: exact private invitation and clickable positive button not confirmed",checked_submit,18)
                step("PASS invite_input: Android EditText equals issued token (value not retained)")
                def current_ime():
                    return ime_state(d.run("shell","dumpsys","input_method",seconds=5,optional=True))
                initial_ime=current_ime()
                if initial_ime is True:
                    # One Back, only with Android reporting the IME shown.
                    d.run("shell","input","keyevent","4")
                    wait("invite_input: Android did not confirm the keyboard hidden",
                         lambda:True if current_ime() is False else None,10)
                    checked=wait("invite_input: exact invitation unavailable after hiding Android IME",
                                 checked_submit,12)
                    step("PASS invite_input: Android IME dismissed; exact form checked again")
                else:
                    step("INFO Android IME at invite submit: "+("hidden" if initial_ime is False else "unknown"))
                d.tap(*center(checked))
                step("PASS invite_action: sent tap to the enabled app positive button")
                del token
                (host/"approve").touch()
                def host_line(text):
                    return text in (args.private/"desktop-peer.log").read_text(errors="replace")
                def paired():
                    if host_line("WAIT_A_1"):
                        return True
                    if host_line("Accept timed out") or p.poll() is not None:
                        live=d.dump()
                        if node(live,"Unirme") is not None:
                            raise Fail("invite_submit: invitation form still active and desktop never paired")
                        if node(live,"Invitación local inválida") is not None:
                            raise Fail("invite_submit: app rejected the exact invitation")
                        if node(live,"Preparando Link local") is not None:
                            step("INFO Android remained in local Link preparation")
                        if host_line("Accept timed out"):
                            raise Fail("app_tcp: input/route passed but desktop accepted no app connection")
                        raise Fail("app_pairing: desktop exited before encrypted pairing was verified")
                    return None
                # A real authenticated peer is conclusive; a post-submit
                # uiautomator dump can time out against the running game view.
                wait("app_pairing: desktop did not reach authenticated WAIT_A_1",paired,98)
                step("PASS app_pairing: APK and native desktop peer completed the real TLS invitation")
                d.run("shell","input","keyevent","96")
                (host/"press-a-1").touch()
                wait("round_one: desktop never completed first cable round",lambda:True if host_line("WAIT_A_2") else None,35)
                wait("round_one: Android did not show amber A",lambda:color_mode("amber"),25)
                step("PASS round_one: both players completed four cable exchanges without a reset")
                d.run("shell","input","keyevent","96")
                (host/"press-a-2").touch()
                wait("round_two: desktop never verified both exact rounds",lambda:True if (host/"verified").exists() else None,35)
                wait("round_two: Android did not show green result",lambda:color_mode("green"),25)
                step("PASS ANDROID LINK: role-1 APK + exact native TLS peer, two fresh A gates, eight serial transactions")
            finally:
                if host.is_dir():
                    (host/"cancel").touch()
                d.run("shell","rm","-f",d.xml,d.pic,optional=True)
                if p.poll() is None:
                    try: p.wait(timeout=4)
                    except subprocess.TimeoutExpired:
                        import signal
                        os.killpg(p.pid,signal.SIGTERM)
                        try: p.wait(timeout=3)
                        except subprocess.TimeoutExpired: os.killpg(p.pid,signal.SIGKILL); p.wait()
                for name in ("invite.txt","lab-key.p12"):
                    (host/name).unlink(missing_ok=True)


if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--adb",required=True)
    parser.add_argument("--serial",required=True)
    for name in ("player","peer","private"):
        parser.add_argument("--"+name,type=Path,required=True)
    try: run(parser.parse_args())
    except (Fail,OSError,ValueError,zipfile.BadZipFile,subprocess.TimeoutExpired) as exc:
        # An untrusted SDK command/XML may include the invitation. Only
        # authored Fail labels are fit to include in CI logs.
        print("FAIL "+(str(exc) if isinstance(exc,Fail) else "local fixture/ADB preflight error"),file=sys.stderr)
        sys.exit(1)
