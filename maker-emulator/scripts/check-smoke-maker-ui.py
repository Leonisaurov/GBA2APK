#!/usr/bin/env python3
"""Host-only tests for the disposable Maker UI observer."""
from contextlib import redirect_stdout
import hashlib
import importlib.util
import io
from pathlib import Path
import shlex
import subprocess
import tempfile
import sys
from types import SimpleNamespace
from unittest.mock import patch
import xml.etree.ElementTree as ET

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("maker_smoke", Path(__file__).with_name("smoke-maker.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

def node(owner, **kwargs):
    return ET.Element("node", {"package":owner, "enabled":"true", "clickable":"true",
                             "bounds":"[0,0][20,20]", **kwargs})

def check_raises(klass, callback):
    try:
        callback()
    except klass:
        return
    raise AssertionError(f"{klass.__name__} expected")

paths=[]
commands=[]
xml='<hierarchy><node package="app.gbamaker.maker" enabled="true" /></hierarchy>'
def observer(*args, **kwargs):
    commands.append((args,kwargs))
    if args[1:4]==("uiautomator","dump","--compressed"):
        paths.append(args[-1])
        return ""
    if args[:2]==("exec-out","cat"):
        if len(paths)==1: return xml
        raise RuntimeError("no XML written despite successful dump")
    if args[1:3]==("rm","-f"): return ""
    raise AssertionError(args)

with patch.object(m,"adb",side_effect=observer):
    assert m.nodes()[0].attrib["package"]==m.MAKER
    check_raises(RuntimeError,m.nodes)
assert paths[0]!=paths[1] and all(p.startswith("/data/local/tmp/gbamaker-smoke-") for p in paths)
assert [a[-1] for a,k in commands if a[1:3]==("rm","-f")]==paths
assert all(0<k["timeout"]<=9 for _,k in commands)
with patch.object(m,"adb",side_effect=("",'<hierarchy/>',"")):
    check_raises(ET.ParseError,m.nodes)
with patch.object(m,"adb",side_effect=(subprocess.TimeoutExpired("uiautomator",9),"")) as adb:
    check_raises(subprocess.TimeoutExpired,m.nodes)
    assert not any(c.args[0]=="exec-out" for c in adb.call_args_list)

text="Elegir ROM .gba"
with patch.object(m,"nodes",return_value=[node("not.Maker",text=text),node(m.MAKER,text=text,enabled="false")]):
    assert m.locate(m.exact(text)) is None
with patch.object(m,"nodes",return_value=[node(m.MAKER,text=text)]):
    assert m.locate(m.exact(text))==("10","10")
with patch.object(m,"nodes",return_value=[node(m.MAKER,text="Downloads"),node(m.DOCUMENTS[0],**{
    "text":"Downloads","resource-id":"com.android.documentsui:id/toolbar_title"}),
    node(m.DOCUMENTS[0],**{"content-desc":"Show roots"})]),patch.object(m,"adb") as adb,patch.object(m,"tap") as row:
    m.downloads()
    assert adb.call_count==1 and row.call_count==1
    pred=row.call_args.args[0]
    assert pred(node(m.DOCUMENTS[1],text="Downloads").attrib)
    assert not pred(node(m.MAKER,text="Downloads").attrib)
    assert not pred(node(m.DOCUMENTS[0],**{"text":"Downloads","resource-id":"com.android.documentsui:id/toolbar_title"}).attrib)

wait=node("android",**{"resource-id":"android:id/aerr_wait"})
for label,expected in (("Application Not Responding: com.android.systemui","SystemUI not responding"),
                      ("Application Not Responding: com.android.systemui.other","other"),
                      ("Application Not Responding: app.gbamaker.maker","other"),
                      ("app.gbamaker.maker/.MakerActivity","Maker"),
                      ("com.android.documentsui/.files.FilesActivity","DocumentsUI")):
    with patch.object(m,"adb",return_value=f"  mCurrentFocus=Window{{213d1 u0 {label}}}\n"):
        assert m.current_focus()==expected
picker_focus="  mCurrentFocus=Window{abcd u0 com.android.documentsui/.picker.PickActivity}"
with patch.object(m,"adb",return_value=(
    "WINDOW MANAGER DISPLAY CONTENTS (dumpsys window displays)\n" + picker_focus+"\n"
    "WINDOW MANAGER WINDOWS (dumpsys window windows)\n")) as adb:
    assert m.picker_owner()==m.DOCUMENTS[0]
    adb.assert_called_once_with("shell","dumpsys","-t","4","window",timeout=6)
assert not m.focus_line_from_dump(
    "WINDOW MANAGER WINDOWS (dumpsys window windows)\n"
    "  mFocusedApp=ActivityRecord{abcd u0 com.android.documentsui/.picker.PickActivity}\n"
    "  Window #1 Window{abcd u0 com.android.documentsui/.picker.PickActivity}\n")
assert not m.focus_line_from_dump(picker_focus)
assert not m.focus_line_from_dump(" "*520+picker_focus+"\n")
assert not m.focus_line_from_dump("x"*(256*1024)+"\n"+picker_focus+"\n")
with patch.object(m,"focus_diagnostic",return_value="other"),patch.object(m,"adb") as adb:
    m.wait_on_systemui([wait])
    assert not adb.called
with patch.object(m,"focus_diagnostic",return_value="SystemUI not responding"),patch.object(m,"adb") as adb, \
     patch.object(m.time,"monotonic",side_effect=[0,0,1,2,4]):
    m.wait_on_systemui([node("android",**{"resource-id":"android:id/aerr_close"})])
    m.wait_on_systemui([wait])
    m.wait_on_systemui([wait])
    m.wait_on_systemui([wait])
    m.wait_on_systemui([wait])
    assert adb.call_count==2 and m._systemui_waits==2
print("PASS Maker host UI observer: private fresh snapshots, genuine scoped controls, bounded exact SystemUI recovery")

offline="Wifi is disabled\r\nScan mode is disabled\r\n"
with patch.object(m,"adb",side_effect=["enabled\r\n",offline]):
    assert m.guest_radio_observation()=="off"
with patch.object(m,"adb",side_effect=["enabled","Wifi is enabled\r\nSSID must not reach diagnostics"]):
    assert m.guest_radio_observation()=="Wi-Fi service reports enabled"
with patch.object(m,"adb",side_effect=["enabled","Wifi is disabled?"]):
    assert m.guest_radio_observation()=="Wi-Fi off not verified"
with patch.object(m,"adb",side_effect=["enabled",subprocess.TimeoutExpired("wifi",8)]):
    assert m.guest_radio_observation()=="Wi-Fi status unavailable"
with patch.object(m,"adb",return_value="disabled") as adb:
    assert m.guest_radio_observation()=="airplane mode not verified" and adb.call_count==1

with patch.object(m.uuid,"uuid4",return_value=SimpleNamespace(hex="a"*32)):
    with patch.object(m,"adb",side_effect=["2000","0","RUNNING_UNLOCKED","a"*32]) as adb:
        assert m.guest_downloads_observation()=="ready"
        shell=adb.call_args.args[-1]
        assert "mkdir -p /sdcard/Download" in shell
        assert "MakerStorage" + "a"*32 + ".gba" in shell
        assert "mktemp" not in shell and "set -C" in shell and "trap " in shell
        # Run the exact generated command against an ordinary local shell;
        # substitute only the test root, without requiring ADB or the guest.
        with tempfile.TemporaryDirectory() as storage:
            target=Path(storage)/("MakerStorage"+"a"*32+".gba")
            probe_command=shell.replace("/sdcard/Download",shlex.quote(storage))
            subprocess.run(["sh","-c",probe_command],check=True,capture_output=True)
            assert not target.exists()
            target.write_text("untouched")
            refused=subprocess.run(["sh","-c",probe_command],check=True,capture_output=True,text=True)
            assert refused.stdout.strip()=="CREATE" and target.read_text()=="untouched"
    with patch.object(m,"adb",side_effect=["2000","0","RUNNING_LOCKED"]) as adb:
        assert m.guest_downloads_observation()=="test user not unlocked" and adb.call_count==3
    with patch.object(m,"adb",side_effect=["2000","0","RUNNING_UNLOCKED","wrong"]):
        assert m.guest_downloads_observation()=="Downloads round-trip mismatch"
    with patch.object(m,"adb",side_effect=["2000","0","RUNNING_UNLOCKED",RuntimeError("read-only mount")]):
        assert m.guest_downloads_observation()=="Downloads shell unavailable"
    with patch.object(m,"adb",side_effect=["2000","0","RUNNING_UNLOCKED",subprocess.TimeoutExpired("storage",10)]):
        assert m.guest_downloads_observation()=="Downloads shell operation timed out"
    for output,diagnostic in [
        ("DIRECTORY","Downloads directory unavailable"),
        ("CREATE","Downloads no-clobber creation unavailable"),
        ("WRITE","Downloads write unavailable"),
        ("READ","Downloads read unavailable"),
        ("CLEANUP","Downloads probe cleanup unavailable"),
    ]:
        with patch.object(m,"adb",side_effect=["2000","0","RUNNING_UNLOCKED",output+"\r\n"]):
            assert m.guest_downloads_observation()==diagnostic

dest="/sdcard/Download/MakerBattery0123456789.gba"
data=m.rom()
checksum=hashlib.sha256(data).hexdigest()
with patch.object(m,"adb",side_effect=["",checksum+"  "+dest]) as adb:
    with redirect_stdout(io.StringIO()) as marker:
        m.stage_download(data,dest)
    assert marker.getvalue()=="MAKER_CANDIDATE_ANDROID_FIXTURE_STAGED_BYTES_OK\n"
    assert adb.call_args_list[0].args==("shell","-T",f"umask 077; set -C; cat > {dest}")
    assert adb.call_args_list[0].kwargs["stdin"]==data
    assert adb.call_args_list[1].args==("shell","sha256sum",dest)
with patch.object(m,"adb",side_effect=["","0"*64+"  "+dest]):
    check_raises(RuntimeError,lambda:m.stage_download(data,dest))
with patch.object(m,"adb") as adb:
    check_raises(RuntimeError,lambda:m.stage_download(data,dest+"; id"))
    assert not adb.called

for private in (False,True):
    readiness=("Guest private SAF user",m.private_guest_observation,"ready") if private else (
        "Guest Downloads",m.guest_downloads_observation,"ready")
    with patch.object(m,"adb",side_effect=["1","1","35","","","",""]) as adb, \
            patch.object(m,"require_guest_phase") as phases,redirect_stdout(io.StringIO()) as marker:
        m.prepare_guest(private)
        assert marker.getvalue().splitlines()==[
            "MAKER_CANDIDATE_GUEST_RADIOS_OFF",
            "MAKER_CANDIDATE_GUEST_PRIVATE_SAF_USER_READY" if private else "MAKER_CANDIDATE_GUEST_DOWNLOADS_READY"]
        assert [a.args[:3] for a in phases.call_args_list]==[
            ("Guest radios before user/storage readiness",m.guest_radio_observation,"off"),readiness,
            ("Guest radios after user/storage readiness",m.guest_radio_observation,"off")]
        assert phases.call_args.kwargs["consecutive"]==2
        assert callable(phases.call_args.kwargs["observe_pending"])
        assert [a.args for a in adb.call_args_list[3:]]==[
            ("shell","cmd","connectivity","airplane-mode","enable"),
            ("shell","svc","wifi","disable")]*2
    with patch.object(m,"adb",side_effect=["1","1","35","","","",""]), \
            patch.object(m,"require_guest_phase",side_effect=[None,None,RuntimeError("Wi-Fi status unavailable")]), \
            redirect_stdout(io.StringIO()) as marker:
        check_raises(RuntimeError,lambda:m.prepare_guest(private))
        assert not marker.getvalue()

for sequence,seconds,accepted,witness in (
    (["off","Wi-Fi status unavailable","off","off"],20,True,4),
    (["off","Wi-Fi off not verified","off"],8,False,3),
    (["airplane mode not verified"]*3,8,False,3),
):
    class Clock:
        now=0
        def monotonic(self):return self.now
        def sleep(self,amount):self.now+=amount
    clock=Clock()
    observed=iter(sequence)
    steps=[]
    def radio():
        value=next(observed)
        steps.append(value)
        return value
    with patch.object(m,"time",clock):
        def check():m.require_guest_phase("Guest radios",radio,"off",seconds,consecutive=2)
        if accepted:check()
        else:check_raises(RuntimeError,check)
    assert len(steps)==witness
for sequence,seconds,accepted,expected_retry in (
    (["Wi-Fi service reports enabled"]*2+["off"]*2,30,True,True),
    (["Wi-Fi service reports enabled"]*7,20,False,True),
    (["Wi-Fi service reports enabled","Wi-Fi off not verified","Wi-Fi service reports enabled","off","off"],30,True,False),
    (["Wi-Fi service reports enabled"]*4,11,False,False),
    (["Wi-Fi status unavailable"]*5,15,False,False),
    (["Wi-Fi service reports enabled"]*2+["off","airplane mode not verified","off"],15,False,True),
):
    clock=Clock()
    with patch.object(m,"time",clock),patch.object(m,"adb") as adb,redirect_stdout(io.StringIO()) as out:
        probe=iter(sequence).__next__
        def check():m.require_guest_phase("Guest radios",probe,"off",seconds,consecutive=2,
                                         observe_pending=m.wifi_disable_retry())
        if accepted: check()
        else: check_raises(RuntimeError,check)
        if expected_retry:
            adb.assert_called_once_with("shell","cmd","wifi","set-wifi-enabled","disabled",timeout=6)
            assert out.getvalue().count("one AOSP Wi-Fi disable retry")==1
        else:
            adb.assert_not_called()
            assert not out.getvalue()
print("PASS Maker preflight: bounded exact Wi-Fi retry, stable pair, unlocked Downloads and fail-closed readback")

import zipfile
for component, expected in (
    ("com.android.documentsui/.picker.PickActivity",m.DOCUMENTS[0]),
    ("com.google.android.documentsui/com.google.android.documentsui.picker.PickActivity", m.DOCUMENTS[1]),
    ("com.android.documentsui/.files.FilesActivity",None),
    ("com.android.documentsui/.picker.PickActivityExtra",None),
    ("app.gbamaker.maker/.MakerActivity",None)):
    with patch.object(m,"focus_line",return_value=f"mCurrentFocus=Window{{abcd u0 {component}}}"):
        assert m.picker_owner()==expected
with patch.object(m,"nodes",return_value=[node(m.DOCUMENTS[0],text=m.FIXTURE_ROM)]), \
        patch.object(m,"picker_owner",return_value=m.DOCUMENTS[1]),patch.object(m,"wait_on_systemui"):
    assert m.picker_control(lambda a:a.get("text")==m.FIXTURE_ROM) is None
with patch.object(m,"nodes",return_value=[node(m.DOCUMENTS[0],text=m.FIXTURE_ROM)]), \
        patch.object(m,"picker_owner",return_value=m.DOCUMENTS[0]):
    assert m.picker_control(lambda a:a.get("text")==m.FIXTURE_ROM)["text"]==m.FIXTURE_ROM

with patch.object(m,"adb",side_effect=["",data]) as adb,redirect_stdout(io.StringIO()) as output:
    m.stage_private_fixture(data)
    assert adb.call_args_list[0].args[:2]==("shell","-T")
    command=adb.call_args_list[0].args[2]
    assert "set -C" in command and "test ! -e" in command and "/sdcard" not in command
    assert adb.call_args_list[0].kwargs["stdin"]==data
    assert adb.call_args_list[1].args==("exec-out","run-as",m.FIXTURE,"cat","files/"+m.FIXTURE_ROM)
    assert output.getvalue().strip()=="MAKER_CANDIDATE_ANDROID_FIXTURE_STAGED_BYTES_OK"
    with tempfile.TemporaryDirectory() as storage:
        args=shlex.split(command)
        assert args[:2]==["run-as",m.FIXTURE]
        assert subprocess.run(args[2:],cwd=storage,input=data).returncode==0
        target=Path(storage)/"files"/m.FIXTURE_ROM
        assert target.read_bytes()==data
        assert subprocess.run(args[2:],cwd=storage,input=b"changed",capture_output=True).returncode!=0
        assert target.read_bytes()==data
with patch.object(m,"adb") as adb:
    check_raises(RuntimeError,lambda:m.stage_private_fixture(b"not the fixture"))
    check_raises(RuntimeError,lambda:m.read_private_fixture("../escape"))
    assert not adb.called
with patch.object(m,"adb",side_effect=["",b"truncated"]):
    check_raises(RuntimeError,lambda:m.stage_private_fixture(data))

with tempfile.TemporaryDirectory() as storage:
    exported=Path(storage)/"test.apk"
    with zipfile.ZipFile(exported,"w") as z:z.writestr("assets/game.gba",data)
    m.verify_export_rom(exported,data)
    with zipfile.ZipFile(exported,"w") as z:z.writestr("assets/game.gba",bytes(len(data)))
    check_raises(RuntimeError,lambda:m.verify_export_rom(exported,data))
    with zipfile.ZipFile(exported,"w") as z:z.writestr("assets/not-a-game.gba",data)
    check_raises(RuntimeError,lambda:m.verify_export_rom(exported,data))

with patch.object(m,"nodes",return_value=[node(m.DOCUMENTS[0],text=m.FIXTURE_ROOT)]) as fresh, \
     patch.object(m,"picker_owner",return_value=m.DOCUMENTS[0]) as owner:
    route=m.picker_controls(("missing",lambda a:False),
                            ("provider",lambda a:a.get("text")==m.FIXTURE_ROOT))
    assert route is not None and route[0]=="provider"
    fresh.assert_called_once_with()
    owner.assert_called_once_with()
with patch.object(m,"nodes",return_value=[node(m.DOCUMENTS[0],text=m.FIXTURE_ROOT)]), \
     patch.object(m,"picker_owner",return_value=None),patch.object(m,"wait_on_systemui"):
    assert m.picker_controls(("provider",lambda a:a.get("text")==m.FIXTURE_ROOT)) is None
print("PASS Maker private SAF observer: exact genuine picker focus, no-clobber/readback, exact nested ROM, no Downloads prerequisite")


# Record the real hosted accelerator output that originally failed closed,
# then discriminate a negative KVM report and a successful-looking bad exit.
kvm_gate=Path(__file__).with_name("check-candidate-kvm.sh")
with tempfile.TemporaryDirectory() as folder:
    emulator=Path(folder)/"emulator"
    for label,status,want in (
        ("KVM (version 12) is installed and usable.",0,0),
        ("KVM is usable",0,0),
        ("KVM (version 12) is installed and usable.",1,21),
        ("KVM (version 12) is installed and not usable.",0,21),
        ("KVM is installed and usable. Software fallback.",0,21),
        ("HVF is usable",0,21),
    ):
        emulator.write_text(
            "#!/bin/sh\n" +
            'test "$#" = 1 && test "$1" = -accel-check || exit 31\n' +
            "printf '%s\n' accel: " + str(status) + " " + shlex.quote(label) +
            " accel\nexit " + str(status) + "\n"
        )
        emulator.chmod(0o700)
        probe=subprocess.run(["bash",str(kvm_gate),str(emulator)],capture_output=True,text=True)
        assert probe.returncode==want,(label,status,probe.returncode,probe.stderr)
print("PASS Maker hosted KVM gate: exact success, unavailable status and software fallbacks")

# A new ROM runs the actual Maker Activity's prepare(...,true) path:
# personalization is required before a signed APK exposes the Export action.
title=node(m.MAKER,text="Personalizar juego",**{"class":"android.widget.TextView","resource-id":"android:id/alertTitle"})
confirm=node(m.MAKER,text="CREAR APK",**{"class":"android.widget.Button","resource-id":"android:id/button1"})
title_wrong=node("android",text="Personalizar juego",**{"class":"android.widget.TextView","resource-id":"android:id/alertTitle"})
cancel=node(m.MAKER,text="Cancelar",**{"class":"android.widget.Button","resource-id":"android:id/button2"})
save=node(m.MAKER,text="Guardar APK firmada",**{"class":"android.widget.Button"})
signed=node(m.MAKER,text="APK firmada. Puedes instalarla o guardar una copia. No se pudo actualizar el historial.")
build_failed=node(m.MAKER,text="No pude crear la APK: fixture-sensitive details")
import_failed=node(m.MAKER,text="No pude preparar el juego: fixture-sensitive details")
for rows,focus,expected in (
    ([title,confirm],"Maker",("ready",("10","10"))),
    ([title_wrong,confirm],"Maker",None),
    ([title,confirm],"DocumentsUI",None),
    ([title,cancel],"Maker",None),
    ([confirm],"Maker",None),
    ([import_failed],"Maker",("Maker rejected the ROM during preparation",None)),
):
    with patch.object(m,"nodes",return_value=rows),patch.object(m,"current_focus",return_value=focus),patch.object(m,"wait_on_systemui"):
        assert m.maker_initial_build_control()==expected
for rows,focus,expected in (
    ([signed,save],"Maker",("ready",("10","10"))),
    ([signed,save],"DocumentsUI",None),
    ([save],"Maker",None),
    ([signed],"Maker",None),
    ([build_failed,save],"Maker",("Maker reported signing or assembly failure",None)),
):
    with patch.object(m,"nodes",return_value=rows),patch.object(m,"current_focus",return_value=focus),patch.object(m,"wait_on_systemui"):
        assert m.maker_signed_export_control()==expected
for callback,selector in ((m.confirm_maker_initial_build,m.maker_initial_build_control),
                          (m.tap_maker_signed_export,m.maker_signed_export_control)):
    with patch.object(m,"wait_for",return_value=("ready",("10","10"))) as wait,          patch.object(m,"current_focus",return_value="Maker"),patch.object(m,"adb") as adb,redirect_stdout(io.StringIO()):
        callback()
        assert wait.call_args.args[1] is selector
        adb.assert_called_once_with("shell","input","tap","10","10",timeout=6)
    with patch.object(m,"wait_for",return_value=("ready",("10","10"))),          patch.object(m,"current_focus",return_value="DocumentsUI"),patch.object(m,"adb") as adb:
        check_raises(RuntimeError,callback)
        assert not adb.called
print("PASS Maker host observer: genuine customization confirmation precedes witnessed signed export")

# The exact child component comes from the signed APK's public launcher.
manifest=ET.parse(Path(__file__).resolve().parents[1]/"player/src/main/AndroidManifest.xml").getroot()
android="{http://schemas.android.com/apk/res/android}"
launchers=[a.get(android+"name") for a in manifest.findall("./application/activity")
           if a.get(android+"exported")=="true" and any(
               f.find(f"./action[@{android}name='android.intent.action.MAIN']") is not None and
               f.find(f"./category[@{android}name='android.intent.category.LAUNCHER']") is not None
               for f in a.findall("intent-filter"))]
assert launchers==[m.PLAYER],launchers
pkg="app.gbamaker.game.g0123456789abcdef"
component=f"{pkg}/{m.PLAYER}"
with patch.object(m,"adb",return_value=f"priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=false\r\n{component}\r\n") as adb:
    assert m.resolve_player(pkg)==component
    adb.assert_called_once_with("shell","cmd","package","resolve-activity","--brief","--user","0",
              "-a","android.intent.action.MAIN","-c","android.intent.category.LAUNCHER","-p",pkg,timeout=8)
for reply in ("", "No activity found", pkg+"/com.gitsnup.mgbaandroid.PlayerActivity",
              "other.pkg/"+m.PLAYER, f"other.pkg/{m.PLAYER}\n{component}"):
    with patch.object(m,"adb",return_value=reply) as adb:
        check_raises(RuntimeError,lambda: m.one_launch(pkg,"red"))
        assert adb.call_count==1 # no logcat clear, am start, or pixel witness after refusal
with patch.object(m,"adb") as adb:
    check_raises(RuntimeError,lambda: m.resolve_player("other.pkg"))
    assert not adb.called
result=SimpleNamespace(returncode=1,stdout=b"Error type 3",stderr=b"")
with patch.object(m.subprocess,"run",return_value=result):
    try: m.adb("shell","am","start")
    except RuntimeError as e: assert "exit 1" in str(e) and "Error type 3" in str(e)
    else: raise AssertionError("ADB stdout failure must be visible")
print("PASS Maker host launcher: exact manifest, package-filtered component and bounded failure diagnostics")

assert m.player_focus_from_line(f"mCurrentFocus=Window{{abcd u0 {component}}}",component)=="exact generated Player"
assert m.player_focus_from_line(f"mCurrentFocus=Window{{abcd u10 {component}}}",component)=="different window"
assert m.player_focus_from_line(f"mCurrentFocus=Window{{abcd u0 wrong.{component}}}",component)=="different window"
assert m.player_focus_from_line("mCurrentFocus=null",component)=="unavailable"
with patch.object(m,"adb",side_effect=["", "123 124", "0", "123"]):
    assert [m.player_pid(pkg) for _ in range(4)]==[None,None,None,"123"]
with patch.object(m,"adb",side_effect=["","Status: ok","123","First mGBA frame presented",
            "Misleading: First mGBA bitmap drawn on Android Canvas",
            "First mGBA bitmap drawn on Android Canvas"]) as adb, \
     patch.object(m,"resolve_player",return_value=component), \
     patch.object(m,"wait_for",side_effect=lambda description,probe,*_:
         (assert_marker(probe) if "Canvas" in description else probe())), \
     patch.object(m,"player_visible_tone",return_value=lambda: True):
    # Require exact Direct Canvas row for the exact child PID; reject SDL or substring.
    def assert_marker(probe):
        assert probe() is False and probe() is False and probe() is True
    m.one_launch(pkg,"red")
    assert adb.call_args_list[1].args==("shell","am","start","-W","-n",component)
    assert adb.call_args_list[2].args==("shell","pidof",pkg)
    assert all(x.args==("logcat","-d","--pid","123","-v","raw","-s","MakerDirectProof:I") for x in adb.call_args_list[3:])
with patch.object(m,"focus_line",return_value="mCurrentFocus=Window{abcd u0 another.pkg/.Act}"), \
     patch.object(m,"player_pid",return_value=None), \
     patch.object(m,"screenshot",return_value=SimpleNamespace(w=1920,h=1080,format=1,head=16,rgb=lambda x,y:(255,0,0))):
    assert m.frame_diagnostic(component,"123")==("Player focus=different window; process=absent; "
        "surface=1920x1080 RGBA_8888 header 16 center RGB [(255, 0, 0), (255, 0, 0), (255, 0, 0)]; "
        "game rectangle=unavailable")
host=ET.fromstring(f'<node package="{pkg}" bounds="[20,30][1900,1030]">'+''.join(
    f'<node package="{pkg}" content-desc="{label}"/>' for label in
    ("Controles táctiles","Menú del juego","Abrir trucos"))+'</node>')
assert m.player_game_bounds([host],pkg,1920,1080)==(210,30,1500,1000)
assert m.player_game_bounds([host,host],pkg,1920,1080) is None
assert m.player_game_bounds([host],pkg,1920,1020) is None
with patch.object(m,"focus_line",return_value=f"mCurrentFocus=Window{{abcd u0 {component}}}"), \
     patch.object(m,"player_pid",return_value="123"),patch.object(m,"nodes",return_value=[host]), \
     patch.object(m,"screenshot",return_value=SimpleNamespace(w=1920,h=1080,format=2,head=12,rgb=lambda x,y:(230,0,0) if x!=960 else (0,0,0))):
    diagnostic=m.frame_diagnostic(component,"123")
    assert "Player focus=exact generated Player; process=same" in diagnostic
    assert "RGBX_8888 header 12" in diagnostic
    assert "game rectangle=1500x1000 RGB candidates [20, 0, 0]/25" in diagnostic
immersive="mCurrentFocus=Window{abcd u0 ImmersiveModeConfirmation}"
confirmed=f"mCurrentFocus=Window{{abce u0 {component}}}"
systemui="mCurrentFocus=Window{abcd u0 Application Not Responding: com.android.systemui}"
assert m.player_focus_from_line(immersive,component)=="AOSP immersive confirmation"
assert m.player_focus_from_line(systemui,component)=="SystemUI not responding"
assert m.player_focus_from_line(f"mCurrentFocus=Window{{abcd u0 Application Not Responding: {pkg}}}",component)=="generated Player not responding"
assert m.player_focus_from_line("mCurrentFocus=Window{abcd u0 com.android.permissioncontroller/.GrantPermissionsActivity}",component)=="permission controller"
button=ET.fromstring('<node package="com.android.systemui" resource-id="com.android.systemui:id/ok" '
    'class="android.widget.Button" text="Got it" enabled="true" clickable="true" bounds="[20,30][40,50]"/>')
assert m.immersive_confirmation_button([button])==("30","40")
assert m.immersive_confirmation_button([button,button]) is None
with patch.object(m,"focus_line",side_effect=[immersive,immersive,immersive,confirmed,confirmed]), \
     patch.object(m,"player_pid",return_value="123"),patch.object(m,"nodes",return_value=[button]), \
     patch.object(m,"adb") as adb, patch.object(m,"tone",return_value=lambda:True):
    probe=m.player_visible_tone(component,"123","red")
    assert not probe() and not probe() and probe()
    adb.assert_called_once_with("shell","input","tap","30","40",timeout=6)
with patch.object(m,"focus_line",side_effect=[immersive,confirmed]), \
     patch.object(m,"player_pid",return_value="123"),patch.object(m,"nodes",return_value=[button]), \
     patch.object(m,"adb") as adb, patch.object(m,"tone",return_value=lambda:True):
    assert not m.player_visible_tone(component,"123","red")()
    adb.assert_not_called() # focus changed after the stock button snapshot
with patch.object(m,"focus_line",return_value=systemui), \
     patch.object(m,"player_pid",return_value="123"),patch.object(m,"nodes",return_value=[button]), \
     patch.object(m,"wait_on_systemui") as wait,patch.object(m,"adb") as adb:
    assert not m.player_visible_tone(component,"123","red")()
    wait.assert_called_once_with([button])
    adb.assert_not_called()
with patch.object(m,"focus_line",return_value="mCurrentFocus=Window{abc u0 unknown.app/.Act}"), \
     patch.object(m,"nodes",return_value=[button]) as dump,patch.object(m,"adb") as adb:
    assert not m.player_visible_tone(component,"123","red")()
    dump.assert_not_called()
    adb.assert_not_called()
with patch.object(m,"focus_line",side_effect=[confirmed,immersive]), \
     patch.object(m,"player_pid",return_value="123"),patch.object(m,"tone",return_value=lambda:True):
    assert not m.player_visible_tone(component,"123","red")() # stale foreground cannot certify pixels
dims=dict(w=1000,h=600)
with patch.object(m,"screenshot",return_value=SimpleNamespace(**dims,rgb=lambda x,y:(0,0,0))), \
     patch.object(m,"adb") as adb:
    check_raises(RuntimeError,m.drive_a)
    assert not adb.called
with patch.object(m,"screenshot",return_value=SimpleNamespace(**dims,rgb=lambda x,y:(80,80,80) if x==798 else (0,0,0))), \
     patch.object(m,"adb") as adb, patch.object(m,"tone",return_value=lambda: True) as tone, \
     patch.object(m,"wait_for") as wait:
    m.drive_a()
    adb.assert_called_once_with("shell","input","touchscreen","swipe","830","402","830","402","350")
    tone.assert_called_once_with("blue")
    assert wait.call_count==1 and wait.call_args.args[2]==45
print("PASS Maker host Direct Canvas witness: stale SDL ignored, visible A required, exact touch and blue frame checked")
