#!/usr/bin/env python3
"""Verify two Android APKs on direct shared virtual Wi-Fi; no port forwarding."""
import argparse
import hashlib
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
    def button():
        nodes=device.dump()
        if label in (*lab.MANUAL,lab.DISABLE) and (label!=lab.DISABLE or
           lab.find_node(nodes,app,lab.MENU_TITLE) is not None):
            if active_focus(device,app) not in ("game","app-window") or ui_owner(nodes,app)!="player":return None
            return (lab.link_controls(nodes,app) or {}).get(label)
        return lab.find_node(nodes,app,label,actionable=True)
    try:
        node=lab.wait(f"required foreground button unavailable: {label}",button,seconds)
    except lab.Fail as exc:
        raise lab.Fail(f"{exc}; focus={active_focus(device,app)} ui={ui_owner(device.dump(),app)}") from None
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


def enter(device,app,token,prior=None):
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
            made=phases(device) if prior is None else (phase_delta(device,prior) or ())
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
    if name.startswith(("com.android.launcher3/","com.google.android.apps.nexuslauncher/")):
        return "launcher"
    if name.startswith(("com.google.android.setupwizard/","com.android.provision/")):
        return "setup"
    if name.startswith(("Application Not Responding:","Application Error:")):
        return "app-error"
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


def ui_owner(nodes,app):
    known={"android":"android", "com.android.systemui":"systemui",
           "com.android.launcher3":"launcher", "com.google.android.apps.nexuslauncher":"launcher",
           "com.google.android.setupwizard":"setup", "com.android.provision":"setup",
           "com.android.permissioncontroller":"permissions","com.google.android.permissioncontroller":"permissions",
           "com.android.inputmethod.latin":"keyboard","com.google.android.inputmethod.latin":"keyboard"}
    owners={("player" if n.get("package")==app else known.get(n.get("package"),"foreign"))
            for n in nodes}
    return "+".join(sorted(owners)) if owners else "empty"


def existing_player_not_foreground(raw,app):
    if raw is None or resumed_game(raw,app):
        return False
    # Require a different explicit top-resumed activity AND an exact
    # existing Player record; missing/unparseable dumps cannot authorize.
    names=re.findall(rb"(?m)^\s*topResumedActivity\s*[=:]\s*ActivityRecord\{[^\r\n{}]*? u\d+ ([^\s}]+)",raw)
    expected=(app.encode()+b"/.DirectActivity",app.encode()+b"/com.gitsnup.mgbaandroid.DirectActivity")
    if len(set(names))!=1 or names[0] in expected:
        return False
    return any(re.search(rb"(?m)^\s*\* Hist[^\r\n]*ActivityRecord\{[^\r\n{}]*? u\d+ "+
                         re.escape(name)+rb"(?=[\s}])",raw) is not None for name in expected)


def exact_keyguard(device):
    raw=device.run("shell","dumpsys","window","policy",seconds=5,optional=True)
    return re.search(rb"(?m)^[ \t]*(?:mShowingLockscreen|mKeyguardShowing)=true[ \t]*\r?$",raw or b"") is not None


def error_process(name,app):
    if name==app or name.startswith(app+":"):return "player"
    if name=="com.android.systemui":return "systemui"
    if name in ("system_server","android"):return "system-server"
    return "other" if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.]*(?::[A-Za-z0-9_.]+)?",name) else "unknown"


def focused_error(raw,app):
    titles=set(re.findall(rb"(?m)^[ \t]*mCurrentFocus=Window\{[^\r\n{}]*? u\d+ "
                          rb"(Application Not Responding:|Application Error:) ([^\r\n{}]+)\}[ \t]*\r?$",
                          raw or b""))
    if len(titles)!=1 or focus_kind(raw,app)!="app-error":return None
    kind,name=titles.pop()
    return ("anr" if kind==b"Application Not Responding:" else "error",
            error_process(name.decode("ascii","replace"),app))


def error_events(raw,app):
    if raw is None:return None
    events={}
    for line in raw.splitlines():
        match=re.search(rb"\b(am_anr|am_crash|am_kill)\s*:\s*\[(\d+),(\d+),([^,\]]+),",line)
        # Preserve only typed data in keys, never raw reason, message, names, or PID.
        if match:
            tag,user,pid,name=match.groups()
            stamp=re.match(rb"^\s*(\d{9,}\.\d+)\s",line)
            if stamp:
                events[(stamp[1],tag,user,pid)]=(tag.decode("ascii"),error_process(name.decode("ascii","replace"),app))
    return events


def memory_bucket(raw):
    got=re.findall(rb"(?m)^MemAvailable:[ \t]+([0-9]+) kB[ \t]*\r?$",raw or b"")
    if len(got)!=1:return "unknown"
    kb=int(got[0])
    return "under-128MiB" if kb<128*1024 else "128-511MiB" if kb<512*1024 else "512MiB-or-more"


def capture_error_events(device,app):
    return error_events(device.run("shell","logcat","-d","-b","events","-v","epoch","-t","160","-s",
                                   "am_anr","am_crash","am_kill",seconds=6,optional=True),app)


def summarize_error(device,app,before):
    snapshots=[focused_error(device.run("shell","dumpsys","window",*section,seconds=4,optional=True),app)
               for section in (("windows",),("displays",),())]
    known={x for x in snapshots if x is not None}
    focus="/".join(known.pop()) if len(known)==1 else "ambiguous" if known else "unknown"
    after=capture_error_events(device,app)
    if after is None or before is None:
        event_note="unavailable"
    else:
        stages=sorted({"/".join(v) for k,v in after.items() if k not in before})
        event_note=",".join(stages) if stages else "no-new-typed-event"
    guest=memory_bucket(device.run("shell","cat","/proc/meminfo",seconds=4,optional=True))
    try:host=memory_bucket(Path("/proc/meminfo").read_bytes())
    except OSError:host="unknown"
    return f"window={focus} events={event_note} guest-memory={guest} runner-memory={host}"


def open_android_link_menu(device,app,role,seconds=90):
    # At most one verified task refocus per AVD during this disposable run.
    recovered=getattr(device,"link_task_refocused",False)
    keyguard_dismissed=False
    dismissed=False
    toolbar_taps=0
    details=("unknown","empty")
    errors_before=capture_error_events(device,app)
    def probe():
        nonlocal dismissed,toolbar_taps,details,recovered,keyguard_dismissed
        nodes=device.dump()
        focus=active_focus(device,app)
        details=(focus,ui_owner(nodes,app))
        if focus=="system-window" and not keyguard_dismissed and exact_keyguard(device):
            device.run("shell","input","keyevent","224")  # Wakeup; never a coordinate tap.
            device.run("shell","wm","dismiss-keyguard",optional=True)
            keyguard_dismissed=True
            return None
        if focus=="launcher" and not recovered:
            snapshot=device.run("shell","dumpsys","activity","activities",seconds=6,optional=True)
            if existing_player_not_foreground(snapshot,app) and events(device).count("CORE_OPEN")==1:
                recovered=True
                device.link_task_refocused=True
                device.run("shell","am","start","-W","--activity-reorder-to-front","-n",
                           app+"/com.gitsnup.mgbaandroid.DirectActivity",seconds=25)
                lab.step(f"INFO dual_menu role {role}: brought the exact existing Player task forward")
                return None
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
        link=lab.find_node(nodes,app,"Cable Link","Link","Link Wi-Fi experimental",actionable=True)
        if link is not None:
            if recovered and events(device).count("CORE_OPEN")!=1:
                raise lab.Fail("Player task refocus restarted a fixture core")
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
                 f"toolbar-taps={toolbar_taps} fullscreen-confirmed={dismissed} refocused={recovered}")
        if details[0]=="app-error":
            lab.step(f"INFO dual_error role {role}: {summarize_error(device,app,errors_before)}")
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


def prepare_game_focus(device,app,role,errors_before,seconds=42):
    """Before either peer starts Link: confirm exact Player foreground on both guests."""
    dismissed=False
    stable=0
    last="unknown"
    def probe():
        nonlocal dismissed,stable,last
        nodes=device.dump()
        last=active_focus(device,app)
        if last=="immersive-confirmation" and not dismissed:
            prompt=fullscreen_prompt(nodes,display_viewport(device))
            if (prompt is not None and
                resumed_game(device.run("shell","dumpsys","activity","activities",seconds=6,optional=True),app) and
                active_focus(device,app)=="immersive-confirmation"):
                device.tap(*lab.center(prompt))
                dismissed=True
                lab.step(f"PASS dual_prepare_prompt: role {role} confirmed exact Android fullscreen tutorial")
            stable=0
            return None
        if (last=="game" and ui_owner(nodes,app)=="player" and
            lab.find_node(nodes,app,"Menú del juego",actionable=True) is not None and
            active_focus(device,app)=="game"):
            stable+=1
            if stable==2:return True
        else:stable=0
        return None
    try:
        lab.wait(f"dual_prepare: role {role} did not reach stable foreground Player before Link",probe,seconds)
    except lab.Fail:
        lab.step(f"INFO dual_prepare role {role}: focus={last} fullscreen-confirmed={dismissed}")
        if last=="app-error":
            lab.step(f"INFO dual_prepare_error role {role}: {summarize_error(device,app,errors_before)}")
        raise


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


def approve_host(device,app,decision="Aceptar"):
    def approval():
        nodes=device.dump()
        if lab.find_node(nodes,app,"¿Aceptar al invitado?") is None:
            return None
        return lab.find_node(nodes,app,decision,actionable=True)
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


def events(device):
    raw=device.run("logcat","-d","-v","raw","-s","MakerLinkLab:I",seconds=5,optional=True)
    return tuple(lab.safe_link_phases(raw,unique=False))


def phase_delta(device,before):
    now=events(device)
    # A stale cursor or truncated log is no evidence of a new event.
    return now[len(before):] if now[:len(before)]==before else None


def expect_new(device,before,required,label,forbidden=(),seconds=36):
    def probe():
        fresh=phase_delta(device,before)
        if fresh is None:
            return None
        if any(x in fresh for x in forbidden):
            raise lab.Fail(label+": rejected/cancelled attempt advanced unexpectedly")
        return fresh if canvas_progress(fresh,required) else None
    return lab.wait(label,probe,seconds)


LINK_TRAFFIC=("ATTEMPT_STARTED","WORKER_STARTED","HOST_BOUND","TCP_CONNECT_BEGIN",
              "APP_PAIRED","LOCAL_CABLE_OWNER_STARTED")


def check_link_idle_events(current,allow_consent=False):
    forbidden=LINK_TRAFFIC if allow_consent else LINK_TRAFFIC+("LAN_CONSENT_GRANTED",)
    if not current or any(x in current for x in forbidden):
        raise lab.Fail("consent-only stage unexpectedly started Link activity or evidence was missing")


def exact_idle_link(nodes,app):
    return ui_owner(nodes,app)=="player" and lab.idle_link(nodes,app)


def dismiss_idle_link(device,app):
    def gate():
        nodes=device.dump()
        if exact_idle_link(nodes,app) and active_focus(device,app) in ("game","app-window"):
            return True
        return None
    try:
        lab.wait("idle Cable Link por red local dialog not actionable for Back",gate,25)
    except lab.Fail as exc:
        raise lab.Fail(f"{exc}; focus={active_focus(device,app)} ui={ui_owner(device.dump(),app)}") from None
    device.run("shell","input","keyevent","4")
    foreground_controls(device,app)


def verify_opt_in(device,app,role):
    check_link_idle_events(events(device))
    enter_link(device,app,role)
    cancel=lab.wait("opt_in: default-off consent dialog unavailable",
                    lambda:lab.consent_button(device.dump(),app,"Volver"),25)
    lab.step(f"PASS opt_in_default_off: role {role} needs real first-use consent")
    device.tap(*lab.center(cancel))
    foreground_controls(device,app)
    check_link_idle_events(events(device))
    enter_link(device,app,role)
    # Reopening must still require consent after dismissing it; never connect yet.
    try:
        lab.activate_link(device,app,lambda nodes:exact_idle_link(nodes,app) and
                          active_focus(device,app) in ("game","app-window"))
    except lab.Fail as exc:
        raise lab.Fail(f"{exc}; focus={active_focus(device,app)} ui={ui_owner(device.dump(),app)}") from None
    expect_new(device,(),("LAN_CONSENT_SHOWN","LAN_CONSENT_SHOWN","LAN_CONSENT_GRANTED"),
               "opt_in: consent dismissal/reopen/activation events missing",LINK_TRAFFIC)
    check_link_idle_events(events(device),allow_consent=True)
    dismiss_idle_link(device,app)
    # Reopen and close again to verify Back left the preference enabled,
    # without implicit host/join or another grant.
    before_reopen=events(device)
    enter_link(device,app,role)
    dismiss_idle_link(device,app)
    expect_new(device,before_reopen,("LINK_MENU_OPEN",),"opt_in: Back changed consent preference",
               LINK_TRAFFIC+("LAN_CONSENT_SHOWN","LAN_CONSENT_GRANTED","LAN_CONSENT_REVOKED"))
    check_link_idle_events(events(device),allow_consent=True)
    lab.step(f"PASS opt_in_no_listener: role {role} returned to game, retained consent, and did not start Link")


def verify_opt_out(device,app,role):
    old=events(device)
    enter_link(device,app,role)
    lab.wait("opt_out: expected unpaired Link menu",lambda:True if exact_idle_link(device.dump(),app) and
             active_focus(device,app) in ("game","app-window") else None,22)
    click(device,app,"Desactivar Link")
    expect_new(device,old,("LAN_CONSENT_REVOKED",),"opt_out: real revocation not observed",LINK_TRAFFIC)
    enter_link(device,app,role)
    button=lab.wait("opt_out: exact opt-in prompt did not return",
                     lambda:lab.consent_button(device.dump(),app,"Volver"),25)
    device.tap(*lab.center(button))
    foreground_controls(device,app)
    expect_new(device,old,("LAN_CONSENT_REVOKED","LAN_CONSENT_SHOWN"),"opt_out did not stay off",
               LINK_TRAFFIC+("LAN_CONSENT_GRANTED",))
    lab.step(f"PASS opt_out: role {role} returned to consent gate without reopening Link")


def enter_link(device,app,role):
    device.tap(*lab.center(open_android_link_menu(device,app,role)))


def new_invite(host,app,ip,seen):
    nodes=choose(host,app,ip,True)
    invitation=invite_from(nodes,app,ip)
    if invitation is None:
        raise lab.Fail("host: original invitation did not identify the host's WLAN address")
    signature=hashlib.sha256(invitation.encode("ascii")).digest()
    if signature in seen:
        raise lab.Fail("host reused an old invitation")
    seen.add(signature)
    return invitation


def authenticate_attempt(devices,apps,ips,seen,decision):
    host,guest=devices
    old=[events(host),events(guest)]
    enter_link(host,apps[0],0);enter_link(guest,apps[1],1)
    choose(guest,apps[1],ips[1],False)
    invitation=new_invite(host,apps[0],ips[0],seen)
    enter(guest,apps[1],invitation,old[1])
    del invitation
    approve_host(host,apps[0],decision)
    if decision=="Rechazar":
        forbid=("APP_PAIRED","LOCAL_CABLE_OWNER_STARTED")
        expect_new(host,old[0],("HOST_TOKEN_ACCEPTED","USER_INVITE_REJECT","HOST_KEY_ALIAS_REMOVED","WORKER_FAILED"),
                   "host: guest rejection / key cleanup missing",forbid)
        expect_new(guest,old[1],("TLS_VERIFIED","TOKEN_SENT","WORKER_FAILED"),"guest: refused invitation not observed",forbid)
        foreground_controls(host,apps[0]);foreground_controls(guest,apps[1])
        for i,d in enumerate(devices):
            expect_new(d,old[i],("WORKER_FAILED",),"rejected invitation did not settle",forbid)
        lab.step("PASS lifecycle_reject: exact guest rejected in real UI, key alias removed, no cable owner")
        return
    expect_new(host,old[0],("HOST_TLS_VERIFIED","HOST_TOKEN_ACCEPTED","HOST_KEY_ALIAS_REMOVED","APP_PAIRED"),
               "host: new invitation not authenticated")
    expect_new(guest,old[1],("TCP_CONNECTED","GUEST_PIN_VERIFIED","TLS_VERIFIED","HOST_APPROVED","APP_PAIRED"),
               "guest: new invitation not authenticated")
    for i,d in enumerate(devices):
        expect_new(d,old[i],("LOCAL_CABLE_OWNER_STARTED",),"native cable owner did not start")


def cancel_invitation(host,app,ip,seen):
    old=events(host)
    enter_link(host,app,0)
    new_invite(host,app,ip,seen)
    click(host,app,"Cancelar")
    expect_new(host,old,("HOST_BOUND","USER_INVITE_CANCEL","HOST_KEY_ALIAS_REMOVED","WORKER_FAILED"),
               "host: cancelled invitation did not release listener/key",("APP_PAIRED","LOCAL_CABLE_OWNER_STARTED"))
    foreground_controls(host,app)
    lab.step("PASS lifecycle_cancel: cancelled pending real invitation, listener/key released, no cable owner")


def parts(device,app):
    device.tap(*lab.center(foreground_controls(device,app)))
    click(device,app,"Partidas")


def state_control(nodes,app,label,enabled):
    if lab.find_node(nodes,app,"Cerrar Partidas",actionable=True) is None:
        return None
    found=[]
    for n in nodes:
        if n.get("package")!=app or n.get("class")!="android.widget.Button":
            continue
        text=n.get("text","").splitlines()
        if not text or text[0]!=label or n.get("enabled")!=("true" if enabled else "false"):
            continue
        if enabled and n.get("clickable")!="true":
            continue
        if not enabled and "No disponible durante Link" not in text[1:]:
            continue
        found.append(n)
    return found[0] if len(found)==1 else None


def verify_state_locked(device,app):
    parts(device,app)
    for label in ("Guardar rápido","Cargar rápido","Guardar en ranura","Cargar ranura"):
        moves=0
        def disabled():
            nonlocal moves
            nodes=device.dump()
            if state_control(nodes,app,label,False) is not None:
                return True
            pane=[n for n in nodes if n.get("package")==app and n.get("class")=="android.widget.ScrollView"
                  and n.get("scrollable")=="true"]
            if (moves<3 and len(pane)==1 and
                lab.find_node(nodes,app,"Cerrar Partidas",actionable=True) is not None):
                bounds=lab.BOUNDS.fullmatch(pane[0].get("bounds",""))
                if bounds is not None:
                    x1,y1,x2,y2=map(int,bounds.groups())
                    if x1<x2 and y2-y1>=60:
                        x=(x1+x2)//2
                        device.run("shell","input","swipe",str(x),str((y1+4*y2)//5),
                                   str(x),str((4*y1+y2)//5),"250")
                        moves+=1
            return None
        lab.wait("save/load controls failed to show Link's disabled reason",disabled,26)
    click(device,app,"Cerrar Partidas")


def verify_state_resume(device,app):
    # At this point verify_disconnect left the idle Link menu open.
    dismiss_idle_link(device,app)
    for label,marker in (("Guardar rápido","QUICK_STATE_PERSISTED"),("Cargar rápido","QUICK_STATE_RELOADED")):
        old=events(device)
        parts(device,app)
        row=lab.wait("solo save/load control is not active",lambda:state_control(device.dump(),app,label,True),22)
        device.tap(*lab.center(row))
        expect_new(device,old,(marker,),"native quick file did not persist/reload after unlink")


def prepare_lifecycle(devices,apps,ips,components):
    seen=set()
    host,guest=devices
    authenticate_attempt(devices,apps,ips,seen,"Rechazar")
    cancel_invitation(host,apps[0],ips[0],seen)
    authenticate_attempt(devices,apps,ips,seen,"Aceptar")
    for d,app in zip(devices,apps):
        verify_state_locked(d,app)
    lab.step("PASS lifecycle_lock: both real Partidas dialogs disable quick and slot save/load while linked")
    prior_h,prior_g=events(host),events(guest)
    guest.run("shell","input","keyevent","3")  # Home, not an emulator restart
    expect_new(guest,prior_g,("APP_PAUSED","LOCAL_CABLE_OWNER_STOPPED"),"guest pause did not stop its cable owner")
    expect_new(host,prior_h,("PEER_CABLE_FELL_BACK_SOLO",),"host did not resume solo after guest backgrounded")
    guest.run("shell","am","start","-W","--activity-reorder-to-front","-n",components[1],seconds=25)
    expect_new(guest,prior_g,("APP_PAUSED","APP_RESUMED"),"guest did not resume after backgrounding",("CORE_OPEN",))
    if any(events(d).count("CORE_OPEN")!=1 for d in devices):
        raise lab.Fail("pause/reopen unexpectedly rebooted a fixture")
    lab.step("PASS lifecycle_pause: guest backgrounded; both cable owners reset, same Player activities resumed")
    authenticate_attempt(devices,apps,ips,seen,"Aceptar")
    if any(events(d).count("APP_PAIRED")!=2 or events(d).count("CORE_OPEN")!=1 for d in devices):
        raise lab.Fail("fresh invitation did not reconnect both existing Player activities exactly twice")
    lab.step("PASS lifecycle_reconnect: a fresh accepted invitation reconnected both without restarting either core")


def unlink_complete(delta,role):
    if delta is None:return False
    if any(x in delta for x in ("CORE_OPEN","APP_PAIRED","LOCAL_CABLE_OWNER_STARTED")):
        raise lab.Fail(f"role {role}: cable detached by restart or replacement rather than unlink")
    if role==0:
        return "PEER_CABLE_FELL_BACK_SOLO" in delta
    # Closing the guest wire in the real UI can be observed by its next owner
    # tick before the queued local stop runs. Both paths mean this owner left
    # Link; neither suffices without the guest's explicit disconnect first.
    return any(canvas_progress(delta,("USER_LINK_DISCONNECT",marker)) for marker in
               ("LOCAL_CABLE_OWNER_STOPPED","PEER_CABLE_FELL_BACK_SOLO"))


def verify_disconnect(pool,devices,apps):
    previous=[events(d) for d in devices]
    host,guest=devices
    # Use the real guest Link menu to request the closure, not a socket hack.
    guest.tap(*lab.center(open_android_link_menu(guest,apps[1],1)))
    click(guest,apps[1],"Desconectar",24)
    def stopped(device):
        role=devices.index(device)
        return lab.wait(f"real disconnect did not stop role {role} cable owner",
                        lambda: True if unlink_complete(phase_delta(device,previous[role]),role) else None,36)
    wait_both(pool,devices,stopped)
    for role,(device,app) in enumerate(zip(devices,apps)):
        device.tap(*lab.center(open_android_link_menu(device,app,role)))
        def idle():
            snap=device.dump()
            return True if (exact_idle_link(snap,app) and
                            active_focus(device,app) in ("game","app-window")) else None
        lab.wait(f"role {role} did not return to the exact unpaired invitation menu",idle,25)
    lab.step("PASS dual_unlink: real guest disconnect; host resumed solo and both can start fresh invitations")


def player_pid(device,app):
    raw=device.run("shell","pidof",app,seconds=5,optional=True)
    if not raw or not re.fullmatch(rb"[1-9][0-9]*",raw.strip()):
        raise lab.Fail("post-unlink: expected one process for the exact Player package")
    return raw.strip()


def relink_events_exact(before,current):
    # Pairing and native ownership are distinct callbacks on different threads.
    # Require exactly one of each new event, rather than log scheduling order.
    pairs=("APP_PAIRED","LOCAL_CABLE_OWNER_STARTED")
    return (current[:len(before)]==before and before.count("CORE_OPEN")==current.count("CORE_OPEN")==1
            and all(before.count(x)==1 and current.count(x)==2 for x in pairs)
            and "APP_READY" not in current[len(before):])


def verify_post_unlink_repair(pool,devices,apps,ips,seen,pids):
    if len(seen)!=1:
        raise lab.Fail("post-unlink: missing original invitation digest")
    for device,app in zip(devices,apps):
        dismiss_idle_link(device,app)
    before=[events(d) for d in devices]
    authenticate_attempt(devices,apps,ips,seen,"Aceptar")
    if len(seen)!=2 or any(not relink_events_exact(old,events(d)) or player_pid(d,app)!=pid
                          for d,app,pid,old in zip(devices,apps,pids,before)):
        raise lab.Fail("post-unlink: expected two approved pairings, zero restart and one core per Player")
    verify_disconnect(pool,devices,apps)
    if any(not relink_events_exact(old,events(d)) or player_pid(d,app)!=pid
           for d,app,pid,old in zip(devices,apps,pids,before)):
        raise lab.Fail("post-unlink: second disconnect changed pairing or Player identity")
    lab.step("PASS dual_post_unlink_repair: fresh UI/TLS and native owner; 2 pairings, 0 restarts, 1 core per Player")


def run(args):
    if args.verify_post_unlink and (not args.aosp_standard or not args.verify_disconnect or args.verify_lifecycle):
        raise lab.Fail("post-unlink repair requires the separate AOSP disconnect topology")
    if args.focus_only and (args.verify_disconnect or args.verify_lifecycle or args.verify_post_unlink):
        raise lab.Fail("focus-only does not prove lifecycle or unlink")
    if args.host_serial==args.guest_serial:
        raise lab.Fail("two different disposable AVDs are required")
    with tempfile.TemporaryDirectory(dir=args.private,prefix="link-dual-ui-") as root:
        root=Path(root)
        devices=[]
        apps=[]
        components=[]
        endpoint_paths=[args.materials/"player-host",args.materials/"player"]
        for role,serial in enumerate((args.host_serial,args.guest_serial)):
            p=root/str(role)
            p.mkdir()
            devices.append(lab.Device(args.adb,serial,p))
        if any(d.run("shell","getprop","ro.kernel.qemu").strip()!=b"1" for d in devices):
            raise lab.Fail("refusing anything other than two disposable SDK emulators")
        try:
            if args.aosp_standard:
                preflight=importlib.util.spec_from_file_location("aosp_preflight",
                    Path(__file__).with_name("check-aosp-presence-ready.py"))
                aosp=importlib.util.module_from_spec(preflight)
                preflight.loader.exec_module(aosp)
                with ThreadPoolExecutor(max_workers=2) as ready:
                    gates=[ready.submit(aosp.wait_ready,d,role) for role,d in enumerate(devices)]
                    try:
                        for gate in gates:gate.result()
                    except RuntimeError as exc:raise lab.Fail(str(exc)) from None
                lab.step("PASS aosp_readiness: exact HOME, unlocked user, PM and NSD before installing either APK")
            with ThreadPoolExecutor(max_workers=2) as network:
                requests=[network.submit(provision_wifi,d,i) for i,d in enumerate(devices)]
                ips=[job.result() for job in requests]
            if ips[0]==ips[1]:
                raise lab.Fail("shared_wifi: isolated/duplicate AVD WLAN addresses; no direct test")
            for role,(d,path) in enumerate(zip(devices,endpoint_paths)):
                apk=path/f"link-role{role}-qa.apk"
                app,component=lab.apk_gate(apk,path/"component.txt",args.materials/"peer",role)
                apps.append(app)
                components.append(component)
                d.run("shell","settings","put","secure","show_ime_with_hard_keyboard","1")
                d.run("install","--no-streaming",str(apk),seconds=75)
                if role==1:
                    helper=args.materials/"ui-helper/linklab-ui.apk"
                    if not helper.is_file():
                        raise lab.Fail("missing separately signed disposable UiAutomation helper")
                    d.run("install","-t","--no-streaming",str(helper),seconds=65)
            if apps[0]==apps[1]:
                raise lab.Fail("the two exact role APKs did not produce distinct packages")
            lab.step("PASS shared_wifi: distinct AVD WLAN IPs; no redirect, relay or invitation rewrite")
            # Both APKs are installed before either role is started. Snapshot
            # typed Android errors before Player launch, not after its fullscreen prompt.
            before=[capture_error_events(d,app) for d,app in zip(devices,apps)]
            with ThreadPoolExecutor(max_workers=2) as pool:
                launches=[pool.submit(d.run,"shell","am","start","-n",component,seconds=25)
                          for d,component in zip(devices,components)]
                for launched in launches:launched.result()
                wait_both(pool,devices,lambda d:require_canvas(d,devices.index(d),(BLUE,)))
                lab.step("PASS dual_blue_canvas: both distinct role fixtures drew the exact blue A gate")
                blue=wait_both(pool,devices,
                               lambda d:external_frame(d,devices.index(d),apps[devices.index(d)],"blue"))
                gates=[pool.submit(prepare_game_focus,d,app,role,before[role])
                       for role,(d,app) in enumerate(zip(devices,apps))]
                for gate in gates:gate.result()
                lab.step("PASS dual_both_ready: both exact Player toolbars visible before any Link menu")
                if args.focus_only:
                    for d in devices:check_link_idle_events(events(d))
                    lab.step("PASS focus_only: no Link menu, consent, or transport exercised")
                    return
                for role,(d,app) in enumerate(zip(devices,apps)):
                    verify_opt_in(d,app,role)
                seen=set()
                pids=[player_pid(d,app) for d,app in zip(devices,apps)] if args.verify_post_unlink else []
                if args.verify_lifecycle:
                    prepare_lifecycle(devices,apps,ips,components)
                else:
                    for role,(d,app) in enumerate(zip(devices,apps)):
                        d.tap(*lab.center(open_android_link_menu(d,app,role)))
                    lab.step("PASS dual_ui: tapped exact actionable Link controls in both apps")
                    h,g=devices
                    choose(g,apps[1],ips[1],False)
                    token=new_invite(h,apps[0],ips[0],seen)
                    enter(g,apps[1],token)
                    del token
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
                if args.verify_disconnect or args.verify_lifecycle:
                    verify_disconnect(pool,devices,apps)
                if args.verify_post_unlink:
                    verify_post_unlink_repair(pool,devices,apps,ips,seen,pids)
                if args.verify_lifecycle:
                    for d,app in zip(devices,apps):
                        verify_state_resume(d,app)
                    lab.step("PASS lifecycle_saves: both actual Player quick states persisted and reloaded after unlink")
                    for role,(d,app) in enumerate(zip(devices,apps)):
                        verify_opt_out(d,app,role)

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
    p.add_argument("--aosp-standard",action="store_true")
    p.add_argument("--focus-only",action="store_true")
    p.add_argument("--verify-disconnect",action="store_true")
    p.add_argument("--verify-lifecycle",action="store_true")
    p.add_argument("--verify-post-unlink",action="store_true")
    try:
        run(p.parse_args())
    except (lab.Fail,OSError,ValueError,zipfile.BadZipFile,subprocess.TimeoutExpired) as exc:
        print("FAIL "+(str(exc) if isinstance(exc,lab.Fail) else "local dual fixture/ADB preflight error"),
              file=sys.stderr)
        sys.exit(1)
