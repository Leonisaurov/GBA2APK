#!/usr/bin/env python3
"""Real no-credentials Android CI smoke. Use only on a fresh dedicated AVD."""
import os
import argparse, hashlib, re, shlex, struct, subprocess, tempfile, time, uuid, zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

MAKER = "app.gbamaker.maker"
PLAYER = "com.gitsnup.mgbaandroid.PlayerActivity"
DOCUMENTS = ("com.android.documentsui", "com.google.android.documentsui")
FIXTURE = "app.gbamaker.qa.fixture"
FIXTURE_ROOT = "Maker QA fixture"
FIXTURE_ROM = "MakerBatteryFixture.gba"
FIXTURE_APK = "MakerBatteryFixture-GBA.apk"
UI_ERRORS = (RuntimeError, ET.ParseError, subprocess.TimeoutExpired)
SYSTEMUI_LIMIT = 2
_systemui_waits = 0
_systemui_last = float("-inf")

def rom():
    # ARMv4T program: remember SRAM[0] and set a marker. The framebuffer is
    # red before initial persistence and green after the marker survives a reboot.
    cart=bytearray(512)
    # Literal pool starts at 0x110. The loop watches active-low KEYINPUT
    # bit 0 (A). Once pressed, it leaves the backdrop blue until relaunch.
    code=[0xe59f0048, 0xe5d01000, 0xe3510042, 0x03a02e3e, 0x13a0201f,
          0xe3a01042, 0xe5c01000, 0xe59f0030, 0xe1c020b0, 0xe59f002c,
          0xe3a01000, 0xe1c010b0, 0xe59f0024,
          0xe1d010b0, 0xe3110001, 0x1afffffc, 0xe59f000c, 0xe3a02c7c,
          0xe1c020b0, 0xeafffffe, 0x0e000000, 0x05000000, 0x04000000,
          0x04000130]
    struct.pack_into("<I",cart,0,0xea00002e)  # Jump to 0xc0.
    cart[0xa0:0xac]=b"MAKER SAVET "
    cart[0xac:0xb0]=b"BQZX"
    cart[0xb2]=0x96
    cart[0xbd]=(-sum(cart[0xa0:0xbd])-0x19)&255
    struct.pack_into("<24I",cart,0xc0,*code)
    cart[0x130:0x139]=b"SRAM_V113"
    return bytes(cart)

def adb(*args, binary=False, check=True, timeout=35, stdin=None):
    out=subprocess.run(["adb",*args],input=stdin,capture_output=True,timeout=timeout,check=False)
    if check and out.returncode:
        raise RuntimeError(f"adb {args!r}: {out.stderr.decode(errors='replace')}")
    return out.stdout if binary else out.stdout.decode(errors="replace")

def guest_radio_observation():
    try:
        airplane=adb("shell","cmd","connectivity","airplane-mode",timeout=8).strip()
    except UI_ERRORS:
        return "airplane status unavailable"
    if airplane!="enabled":
        return "airplane mode not verified"
    try:
        wifi=adb("shell","cmd","wifi","status",timeout=8).splitlines()
    except UI_ERRORS:
        return "Wi-Fi status unavailable"
    return "off" if wifi and wifi[0]=="Wifi is disabled" else "Wi-Fi off not verified"

def guest_downloads_observation():
    try:
        uid=adb("shell","id","-u",timeout=5).strip()
        current=adb("shell","am","get-current-user",timeout=5).strip()
        if (uid,current)!=("2000","0"): return "ordinary shell / test user not ready"
        unlocked=adb("shell","am","get-started-user-state","0",timeout=5).strip()
    except UI_ERRORS:
        return "user state unavailable"
    if unlocked!="RUNNING_UNLOCKED": return "test user not unlocked"
    try:
        # Match the visible ROM-shaped Downloads file used by the API 35
        # retail-cover lab. Toybox mktemp was only needed in private storage
        # there; a hidden extensionless probe is a different FUSE operation.
        probe=uuid.uuid4().hex
        p=f"/sdcard/Download/MakerStorage{probe}.gba"
        command=(
            f"umask 077; p={p}; "
            "if ! mkdir -p /sdcard/Download; then echo DIRECTORY; exit; fi; "
            'if ! (set -C; : > "$p"); then echo CREATE; exit; fi; '
            """trap 'rm -f "$p"' EXIT; """
            f"""if ! printf '%s' {probe} > "$p"; then echo WRITE; exit; fi; """
            'if ! observed=$(cat "$p"); then echo READ; exit; fi; '
            'if ! rm -f "$p"; then echo CLEANUP; exit; fi; '
            """trap - EXIT; printf '%s' "$observed" """
        )
        result=adb("shell",command,timeout=10).strip()
    except subprocess.TimeoutExpired:
        return "Downloads shell operation timed out"
    except UI_ERRORS:
        return "Downloads shell unavailable"
    if result==probe:
        return "ready"
    return {
        "DIRECTORY":"Downloads directory unavailable",
        "CREATE":"Downloads no-clobber creation unavailable",
        "WRITE":"Downloads write unavailable",
        "READ":"Downloads read unavailable",
        "CLEANUP":"Downloads probe cleanup unavailable",
    }.get(result,"Downloads round-trip mismatch")

def require_guest_phase(label, probe, wanted, seconds, *, consecutive=1):
    end=time.monotonic()+seconds
    observed="not checked"
    streak=0
    while time.monotonic()<end:
        observed=probe()
        streak=streak+1 if observed==wanted else 0
        remaining=end-time.monotonic()
        if remaining<=0:
            break
        if streak>=consecutive:
            return
        time.sleep(min(3,remaining))
    raise RuntimeError(f"{label}: {observed} ({streak}/{consecutive} consecutive checks)")

def private_guest_observation():
    try:
        actual=[adb("shell",*cmd,timeout=5).strip() for cmd in
            [("id","-u"),("am","get-current-user"),("am","get-started-user-state","0")]]
    except UI_ERRORS:
        return "test user state unavailable"
    return "ready" if actual==["2000","0","RUNNING_UNLOCKED"] else "ordinary shell / unlocked test user not ready"

def prepare_guest(private_saf=False):
    if (adb("shell","getprop","ro.kernel.qemu",timeout=8).strip()!="1"
        or adb("shell","getprop","sys.boot_completed",timeout=8).strip()!="1"
        or adb("shell","getprop","ro.build.version.sdk",timeout=8).strip()!="35"):
        raise RuntimeError("Expected a booted disposable AOSP 35 emulator")
    disable_guest_radios()
    require_guest_phase("Guest radios before user/storage readiness",guest_radio_observation,"off",60)
    if private_saf:
        label="Guest private SAF user"
        probe=private_guest_observation
        marker="MAKER_CANDIDATE_GUEST_PRIVATE_SAF_USER_READY"
    else:
        label="Guest Downloads"
        probe=guest_downloads_observation
        marker="MAKER_CANDIDATE_GUEST_DOWNLOADS_READY"
    require_guest_phase(label,probe,"ready",60)
    # Unlock can race with asynchronous guest radio service updates. Ask
    # for off again once, then require a fresh stable pair before staging.
    disable_guest_radios()
    require_guest_phase("Guest radios after user/storage readiness",guest_radio_observation,
                        "off",45,consecutive=2)
    print("MAKER_CANDIDATE_GUEST_RADIOS_OFF",flush=True)
    print(marker,flush=True)

def disable_guest_radios():
    adb("shell","cmd","connectivity","airplane-mode","enable",timeout=15)
    adb("shell","svc","wifi","disable",timeout=15)

def stage_download(data, dest):
    if not re.fullmatch(r"/sdcard/Download/MakerBattery[0-9a-f]{10}\.gba",dest):
        raise RuntimeError("Unexpected disposable ROM path")
    # Shell stdin avoids adb-sync permission/mtime operations on emulated
    # storage. Refuse overwrite; require exact bytes before opening the app.
    quoted=shlex.quote(dest)
    adb("shell","-T",f"umask 077; set -C; cat > {quoted}",stdin=data,timeout=12)
    digest=adb("shell","sha256sum",dest,timeout=8).partition(" ")[0]
    if digest!=hashlib.sha256(data).hexdigest():
        raise RuntimeError("Synthetic ROM failed Downloads readback")
    print("MAKER_CANDIDATE_ANDROID_FIXTURE_STAGED_BYTES_OK",flush=True)

def wait_for(label, probe, seconds=75):
    stop=time.monotonic()+seconds
    err=None
    while time.monotonic()<stop:
        try:
            v=probe()
            if v: return v
        except (RuntimeError, ET.ParseError, subprocess.TimeoutExpired) as x: err=x
        time.sleep(1)
    raise RuntimeError(f"{label} not observed; focused window: {focus_diagnostic()}; latest error: {type(err).__name__ if err else 'none'}")

def nodes():
    # uiautomator may exit successfully without writing anything. Use a fresh
    # shell-private path each time so delayed/failed dumps cannot satisfy a tap.
    path=f"/data/local/tmp/gbamaker-smoke-{uuid.uuid4().hex}.xml"
    try:
        adb("shell","uiautomator","dump","--compressed",path,timeout=9)
        data=adb("exec-out","cat",path,timeout=5)
        root=ET.fromstring(data)
        rows=list(root.iter("node"))
        if root.tag!="hierarchy" or not rows:
            raise ET.ParseError("empty automation hierarchy")
        return rows
    finally:
        try: adb("shell","rm","-f",path,check=False,timeout=4)
        except subprocess.TimeoutExpired: pass

def center(a):
    m=re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]",a.get("bounds",""))
    if not m: return None
    x,y,X,Y=map(int,m.groups())
    if X>x and Y>y: return (str((x+X)//2),str((y+Y)//2))
    return None

def focus_line_from_dump(out):
    # Only complete bounded lines qualify. Never treat mFocusedApp, an OPEN_DOCUMENT
    # intent, a background Window entry, or the XML package alone as current focus.
    candidate=out[:256*1024]
    end=candidate.rfind("\n")
    if end<0:return ""
    return next((v.strip() for v in candidate[:end].split("\n")
                 if len(v)<=512 and v.strip().startswith("mCurrentFocus=")),"")

def focus_line():
    # AOSP 35 prints mCurrentFocus in DisplayContent.dump(); the "windows"
    # subcommand lists windows without the display state. Match proven Studio QA.
    return focus_line_from_dump(adb("shell","dumpsys","-t","4","window",timeout=6))

def current_focus():
    line=focus_line()
    if re.fullmatch(r"mCurrentFocus=Window\{[0-9a-fA-F]+ u[0-9]+ Application Not Responding: com\.android\.systemui\}",line):
        return "SystemUI not responding"
    for package, kind in ((MAKER,"Maker"), *((p,"DocumentsUI") for p in DOCUMENTS)):
        if re.search(r"(?<=[ /])"+re.escape(package)+r"/",line):
            return kind
    return "other" if line else "unknown"

def focus_diagnostic():
    try: return current_focus()
    except UI_ERRORS: return "unavailable"

def wait_on_systemui(rows):
    # Recover only the stock SystemUI Wait button, never an app ANR or a
    # dismissal. Preserve the open activity/picker and the original deadline.
    global _systemui_waits, _systemui_last
    now=time.monotonic()
    if _systemui_waits >= SYSTEMUI_LIMIT or now-_systemui_last<2:
        return
    for n in rows:
        a=n.attrib
        if (a.get("package")=="android" and a.get("resource-id")=="android:id/aerr_wait"
                and a.get("enabled")=="true" and a.get("clickable")=="true"
                and (xy:=center(a)) and focus_diagnostic()=="SystemUI not responding"):
            _systemui_waits+=1
            _systemui_last=now
            adb("shell","input","tap",*xy,timeout=6)
            print("QA: waited for focused disposable SystemUI dialog",flush=True)
            return

def locate(choose):
    rows=nodes()
    for n in rows:
        a=n.attrib
        if a.get("enabled")=="true" and choose(a) and (xy:=center(a)):
            return xy
    wait_on_systemui(rows)
    return None

def tap(choose,label,seconds=75):
    xy=wait_for(label,lambda:locate(choose),seconds)
    adb("shell","input","tap",*xy)

def exact(text,owner=(MAKER,)):
    return lambda a:a.get("package") in owner and (a.get("text")==text or a.get("content-desc")==text)

def maker_initial_build_control():
    # A fresh import opens Maker's customization dialog. Only advance the real
    # dialog; a Maker home button, a background window, or an unrelated positive
    # button never counts as confirmation.
    rows=nodes()
    if current_focus()=="Maker":
        a=[n.attrib for n in rows if n.get("package")==MAKER and center(n.attrib)]
        title=any(v.get("text")=="Personalizar juego" and v.get("class")=="android.widget.TextView"
                  and v.get("resource-id")=="android:id/alertTitle" for v in a)
        if title:
            for v in a:
                if (v.get("resource-id")=="android:id/button1" and v.get("class")=="android.widget.Button"
                        and v.get("text","").casefold()=="crear apk" and v.get("enabled")=="true"
                        and v.get("clickable")=="true"):
                    return "ready",center(v)
        if any(v.get("text","").startswith("No pude preparar el juego:") for v in a):
            return "Maker rejected the ROM during preparation",None
    wait_on_systemui(rows)
    return None

def confirm_maker_initial_build():
    state,xy=wait_for("Maker's Personalizar juego / Crear APK dialog",maker_initial_build_control,90)
    if state!="ready":
        raise RuntimeError(state)
    if current_focus()!="Maker":
        raise RuntimeError("Maker lost focus before the witnessed Create APK confirmation")
    adb("shell","input","tap",*xy,timeout=6)
    print("MAKER_CANDIDATE_ANDROID_MAKER_BUILD_CONFIRMED",flush=True)

def maker_signed_export_control():
    rows=nodes()
    if current_focus()=="Maker":
        a=[n.attrib for n in rows if n.get("package")==MAKER and center(n.attrib)]
        if any(v.get("text","").startswith("No pude crear la APK:") for v in a):
            return "Maker reported signing or assembly failure",None
        signed=any(v.get("text","").startswith(
            "APK firmada. Puedes instalarla o guardar una copia.") for v in a)
        if signed:
            for v in a:
                if (v.get("text")=="Guardar APK firmada" and v.get("class")=="android.widget.Button"
                        and v.get("enabled")=="true" and v.get("clickable")=="true"):
                    return "ready",center(v)
    wait_on_systemui(rows)
    return None

def tap_maker_signed_export():
    state,xy=wait_for("Maker's signed APK status and enabled Export button",maker_signed_export_control,120)
    if state!="ready":
        raise RuntimeError(state)
    if current_focus()!="Maker":
        raise RuntimeError("Maker lost focus before the witnessed Export button")
    adb("shell","input","tap",*xy,timeout=6)

def downloads():
    # Verify the real picker and its Downloads row, not the app title or an
    # arbitrary window. Keep a single fresh probe for each retry.
    def drawer(a):
        return a.get("package") in DOCUMENTS and a.get("content-desc") in ("Show roots","Open navigation drawer")
    def downloads_row(a):
        return exact("Downloads",DOCUMENTS)(a) and not a.get("resource-id","").endswith(":id/toolbar_title")
    def find_route():
        rows=nodes()
        for kind, predicate in (("drawer",drawer),("downloads",downloads_row)):
            for n in rows:
                a=n.attrib
                if a.get("enabled")=="true" and predicate(a) and (xy:=center(a)):
                    return kind,xy
        wait_on_systemui(rows)
        return None
    kind,xy=wait_for("DocumentsUI",find_route)
    adb("shell","input","tap",*xy)
    if kind=="drawer": tap(downloads_row,"Downloads directory")

def picker_owner():
    for pkg in DOCUMENTS:
        component=re.escape(pkg)+r"/(?:"+re.escape(pkg)+r")?\.picker\.PickActivity"
        if re.fullmatch(r"mCurrentFocus=Window\{[0-9a-fA-F]+ u0 "+component+r"\}",focus_line()):
            return pkg
    return None

def picker_controls(*choices):
    rows=nodes()
    owner=picker_owner()
    if owner is not None:
        for name,predicate in choices:
            for n in rows:
                a=n.attrib
                if a.get("enabled")=="true" and a.get("package")==owner and center(a) and predicate(a):
                    return name,a
    wait_on_systemui(rows)
    return None

def picker_control(predicate):
    chosen=picker_controls((None,predicate))
    return chosen[1] if chosen is not None else None

def picker_tap(predicate,label):
    control=wait_for(label,lambda:picker_control(predicate))
    if picker_owner()!=control.get("package"):
        raise RuntimeError("DocumentsUI lost focus before "+label)
    adb("shell","input","tap",*center(control))

def picker_root():
    drawer=lambda a:a.get("content-desc") in ("Show roots","Open navigation drawer")
    root=lambda a:a.get("text")==FIXTURE_ROOT and a.get("resource-id")=="android:id/title" and a.get("class")=="android.widget.TextView"
    kind,control=wait_for("genuine DocumentsUI with private fixture root or navigation drawer",
                          lambda:picker_controls(("root",root),("drawer",drawer)))
    if picker_owner()!=control.get("package"):
        raise RuntimeError("DocumentsUI lost focus before fixture root selection")
    adb("shell","input","tap",*center(control))
    if kind=="drawer":picker_tap(root,"Maker QA fixture root")
    title=lambda a:a.get("text")==FIXTURE_ROOT and a.get("class")=="android.widget.TextView" and a.get("resource-id")!="android:id/title"
    wait_for("private Maker QA fixture title",lambda:picker_control(title))

def save_private_apk():
    edit=lambda a:a.get("class")=="android.widget.EditText" and (a.get("resource-id")=="android:id/title" or a.get("resource-id","").endswith(":id/display_name"))
    picker_tap(edit,"DocumentsUI filename")
    control=wait_for("focused DocumentsUI filename",lambda:picker_control(
        lambda a:edit(a) and a.get("focused")=="true"))
    if picker_owner()!=control.get("package"):
        raise RuntimeError("DocumentsUI lost focus before filename entry")
    old=control.get("text","")
    if not 0<len(old)<=128:
        raise RuntimeError("Unexpected DocumentsUI initial filename")
    adb("shell","input","keyevent","KEYCODE_MOVE_END",*(["KEYCODE_DEL"]*len(old)),timeout=20)
    adb("shell","input","text",FIXTURE_APK,timeout=12)
    wait_for("exact export filename",lambda:picker_control(lambda a:edit(a) and a.get("text")==FIXTURE_APK))
    picker_tap(lambda a:(a.get("resource-id","").endswith(":id/button_save") or
        a.get("resource-id")=="android:id/button1") and a.get("text","").casefold() in ("save","guardar") and a.get("clickable")=="true","real DocumentsUI Save button")

def read_private_fixture(name):
    if name not in (FIXTURE_ROM,FIXTURE_APK):
        raise RuntimeError("Unexpected QA private path")
    return adb("exec-out","run-as",FIXTURE,"cat","files/"+name,binary=True,timeout=30)

def stage_private_fixture(data):
    if data!=rom():
        raise RuntimeError("Only the published synthetic battery fixture may be staged")
    # Quote the program for the remote Android shell. The app UID has access
    # only to its own data; adb root, remount and shared storage are not used.
    program="umask 077; mkdir -p files && test ! -e files/"+FIXTURE_APK+" && (set -C; cat > files/"+FIXTURE_ROM+")"
    adb("shell","-T","run-as "+FIXTURE+" sh -c "+shlex.quote(program),stdin=data,timeout=20)
    if read_private_fixture(FIXTURE_ROM)!=data:
        raise RuntimeError("Private synthetic ROM failed exact readback")
    print("MAKER_CANDIDATE_ANDROID_FIXTURE_STAGED_BYTES_OK",flush=True)

def verify_export_rom(path,data):
    with zipfile.ZipFile(path) as archive:
        found=[entry for entry in archive.infolist() if entry.filename=="assets/game.gba"]
        if len(found)!=1 or found[0].file_size!=len(data) or archive.read(found[0])!=data:
            raise RuntimeError("Exported APK did not preserve the exact synthetic ROM")

class Screen:
    def __init__(self,raw):
        if len(raw)<12: raise RuntimeError("invalid raw screencap")
        self.w,self.h,fmt=struct.unpack_from("<III",raw)
        self.stride={1:4,2:4,3:3}.get(fmt)
        if not self.stride or not (1<=self.w<=8192 and 1<=self.h<=8192):
            raise RuntimeError(f"unsupported screencap {self.w}x{self.h} format {fmt}")
        self.head=len(raw)-self.w*self.h*self.stride
        if self.head not in (12,16): raise RuntimeError(f"unexpected screencap header {self.head}")
        self.raw=raw

    def rgb(self,x,y):
        idx=self.head+(y*self.w+x)*self.stride
        return tuple(self.raw[idx:idx+3])

def screenshot():
    return Screen(adb("exec-out","screencap",binary=True))

def tone(kind):
    idx={"red":0,"green":1,"blue":2}[kind]
    def test():
        f=screenshot()
        for dx in (-8,0,8):
            for dy in (-8,0,8):
                pixel=f.rgb(f.w//2+dx,f.h//2+dy)
                if pixel[idx]<=175 or any(x>=55 for i,x in enumerate(pixel) if i!=idx):
                    return False
        return True
    return test

def a_geometry(w,h):
    # Pin these default layout values to android-ui.c _layout(), size=100%,
    # position=low. No per-device absolute clicks.
    if w<144 or h<144: raise ValueError("SDL view too small")
    cell=max(18,min(max(20,min(min(w,h)//11,120)),min(w,h)//8))
    lo,hi=cell*2,w//2-cell*2
    dpx=lo if hi<lo else max(lo,min(w//5,hi))
    dpy=max(8+3*cell,min(h-3*cell,h-2*cell))
    return (w-dpx+cell//2,dpy-cell-cell//2,cell)

def sdl_surface_boxes(f):
    # Prefer the actual SurfaceView (when exposed by UiAutomator) so system
    # bars and cutouts do not change dummy coordinates. Independently try
    # the fullscreen projection and do not tap without a visible edge.
    bounds=[(0,0,f.w,f.h)]
    for n in nodes():
        a=n.attrib
        if a.get("class") not in ("android.view.SurfaceView","org.libsdl.app.SDLSurface"):
            continue
        nums=re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]",a.get("bounds",""))
        if nums:
            x,y,X,Y=map(int,nums.groups())
            if 0<=x<X<=f.w and 0<=y<Y<=f.h and min(X-x,Y-y)>=144:
                bounds.insert(0,(x,y,X,Y))
    return bounds

def visible_a(f,surface):
    x0,y0,X,Y=surface
    x,y,c=a_geometry(X-x0,Y-y0)
    x+=x0;y+=y0
    if not (2<=x< x+c+1 < f.w and 2<=y< y+c+1 < f.h):
        return None
    # Red or black areas of the synthetic ROM have little green and blue.
    # The semi-transparent gray A button introduces both channels, and a
    # real fill has matching contrast on multiple sides at one location.
    def gray(x,y): return min(f.rgb(x,y)[1:])
    edges=[]
    for fraction in (1,2,3):
        offset=c*fraction//4
        edges.extend((gray(x+2,y+offset)-gray(x-2,y+offset),
                      gray(x+c-3,y+offset)-gray(x+c+1,y+offset),
                      gray(x+offset,y+2)-gray(x+offset,y-2),
                      gray(x+offset,y+c-3)-gray(x+offset,y+c+1)))
    if sum(e>=12 for e in edges)>=8:
        return x+c//2,y+c//2
    return None

def drive_a():
    f=screenshot()
    # UIAutomator is optional; some SDL views expose no accessibility node.
    try: boxes=sdl_surface_boxes(f)
    except (RuntimeError,ET.ParseError,subprocess.TimeoutExpired):
        boxes=[(0,0,f.w,f.h)]
    xy=next((xy for b in boxes if (xy:=visible_a(f,b))),None)
    if not xy:
        raise RuntimeError("SDL frame present, but aligned visible A control not found")
    x,y=map(str,xy)
    adb("shell","input","touchscreen","swipe",x,y,x,y,"220")
    wait_for("on-screen A reaches GBA KEYINPUT and paints blue",tone("blue"),12)

def one_launch(pkg, kind):
    adb("logcat","-c")
    msg=adb("shell","am","start","-W","-n",f"{pkg}/{PLAYER}")
    if "Error" in msg: raise RuntimeError(msg)
    wait_for("mGBA first presented frame",lambda:"First mGBA frame presented" in adb("logcat","-d","-s","GbaMakerPlayer:I"))
    if os.environ.get("MAKER_TEST_SILENT") == "1":
        lines=adb("logcat","-d","-s","GbaMakerPlayer:I")
        if "Audio unavailable; continuing in silent mode" not in lines:
            raise RuntimeError("CI promised a forced audio failure, but did not enter the silent path")
    wait_for(f"{kind} SRAM-backed framebuffer",tone(kind))

def run(args):
    if adb("shell","getprop","ro.kernel.qemu").strip()!="1":
        raise RuntimeError("Must run on a disposable AVD, never on a phone")
    if adb("shell","getprop","sys.boot_completed").strip()!="1":
        raise RuntimeError("AVD not booted")
    radio_status=guest_radio_observation()
    if radio_status!="off":
        raise RuntimeError(f"Guest radios not verified off before staging the ROM: {radio_status}")
    # No account, no user ROM, no testing on a device with an existing package.
    with tempfile.TemporaryDirectory(prefix="maker-device-smoke-") as raw:
        tmp=Path(raw)
        stem="MakerBattery"+uuid.uuid4().hex[:10]
        fixture=tmp/(stem+".gba")
        fixture.write_bytes(rom())
        package="app.gbamaker.game.g"+hashlib.sha256(rom()).hexdigest()[:16]
        existing=adb("shell","pm","list","packages")
        packages=(package,MAKER,FIXTURE) if args.saf_fixture else (package,MAKER)
        if any(f"package:{x}" in existing.splitlines() for x in packages):
            raise RuntimeError("Packages already installed; use a fresh AVD")
        rom_dst=f"/sdcard/Download/{stem}.gba"
        apk_dst=f"/sdcard/Download/{stem}-GBA.apk"
        try:
            if args.saf_fixture:
                if private_guest_observation()!="ready":
                    raise RuntimeError("Private QA user no longer verified unlocked")
                adb("install",str(args.saf_fixture),timeout=90)
                stage_private_fixture(fixture.read_bytes())
            else:
                stage_download(fixture.read_bytes(),rom_dst)
            adb("install",str(args.maker),timeout=90)
            adb("shell","am","start","-W","-n",f"{MAKER}/{MAKER}.MakerActivity")
            tap(exact("Elegir ROM .gba"),"Maker's input button")
            print("MAKER_CANDIDATE_ANDROID_MAKER_INPUT_TAPPED",flush=True)
            if args.saf_fixture:
                picker_root()
                picker_tap(lambda a:a.get("text")==FIXTURE_ROM,"private synthetic .gba file")
            else:
                downloads()
                tap(exact(fixture.name,DOCUMENTS),"synthetic .gba file")
            confirm_maker_initial_build()
            if args.saf_fixture:
                # The genuine customization dialog is opened only after Maker reads
                # and prepares the synthetic ROM selected in DocumentsUI.
                print("MAKER_CANDIDATE_ANDROID_PRIVATE_SAF_IMPORT_OK",flush=True)
            tap_maker_signed_export()
            if args.saf_fixture:
                picker_root()
                save_private_apk()
            else:
                downloads()
                tap(lambda n:n.get("package") in DOCUMENTS and (n.get("resource-id","").endswith(":id/button_save")
                    or n.get("text") in ("Save","SAVE")),"DocumentsUI save button")
            wait_for("SAF export",lambda:locate(lambda a:a.get("package")==MAKER and a.get("text","").startswith("APK guardada.")),120)
            result=tmp/"fixture-signed.apk"
            if args.saf_fixture:
                result.write_bytes(read_private_fixture(FIXTURE_APK))
            else:
                adb("pull",apk_dst,str(result),timeout=90)
            subprocess.run([str(args.apksigner),"verify","--verbose",str(result)],check=True)
            if args.saf_fixture:
                verify_export_rom(result,fixture.read_bytes())
                if read_private_fixture(FIXTURE_ROM)!=fixture.read_bytes():
                    raise RuntimeError("Private fixture changed across import/export")
                print("MAKER_CANDIDATE_ANDROID_PRIVATE_SAF_EXPORT_EXACT_OK",flush=True)
            adb("install",str(result),timeout=90)
            one_launch(package,"red")
            drive_a()
            time.sleep(5)  # Allow the stock mGBA save clean/sync past confirmed frames.
            adb("shell","input","keyevent","KEYCODE_BACK")
            time.sleep(3)
            adb("shell","am","force-stop",package)
            one_launch(package,"green")
            drive_a()
            print("PASS native Android SAF import/export, AndroidKeyStore-signed child install, frame, visible touchscreen A, and battery save relaunch")
        finally:
            for pkg in packages:
                adb("uninstall",pkg,check=False)
            if not args.saf_fixture: adb("shell","rm","-f",rom_dst,apk_dst,check=False)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--maker",type=Path)
    p.add_argument("--apksigner",type=Path)
    p.add_argument("--fixture",type=Path,help="Fixture-only mode; no device used")
    p.add_argument("--prepare-guest",action="store_true",help="Verify offline and writable Downloads on a disposable AVD")
    p.add_argument("--saf-fixture",type=Path,help="Disposable signed SAF helper for the Maker device run")
    p.add_argument("--private-saf",action="store_true",help="Prepare without a Downloads mount")
    args=p.parse_args()
    if args.prepare_guest and not any((args.fixture,args.maker,args.apksigner,args.saf_fixture)):
        prepare_guest(args.private_saf)
    elif args.fixture and not any((args.prepare_guest,args.maker,args.apksigner,args.saf_fixture,args.private_saf)):
        args.fixture.write_bytes(rom())
    elif args.maker and args.apksigner and not any((args.prepare_guest,args.private_saf,args.fixture)):
        run(args)
    else:
        p.error("Specify --prepare-guest, --fixture, or both --maker and --apksigner")
