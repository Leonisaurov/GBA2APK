#!/usr/bin/env python3
"""Validate published Maker Player cheat UX on disposable API 28 KVM."""
import argparse
import hashlib
import importlib.util
import os
import re
import struct
import subprocess
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile
import zlib
from pathlib import Path

ROOT=Path(__file__).resolve().parent.parent
HELPER=Path(__file__).with_name("smoke-maker-cover-kvm.py")
spec=importlib.util.spec_from_file_location("maker_cover_lab",HELPER)
cover=importlib.util.module_from_spec(spec)
spec.loader.exec_module(cover)
MAKER="app.gbamaker.maker"
PLAYER="com.gitsnup.mgbaandroid.DirectActivity"
ROWS=24
VERSIONS={"0.1.15":16,"0.1.17":18,"0.1.18":19,"0.1.19":20,"0.1.22":23,"0.1.23":24,"0.1.24":25}
LANDSCAPE=(720,400)


def fixture_rom():
    """Authored blank GBA, no Nintendo logo, commercial game, code, or save."""
    buf=bytearray(512)
    struct.pack_into("<I",buf,0,0xea00002e)
    struct.pack_into("<I",buf,0xc0,0xeafffffe)
    buf[0xa0:0xac]=b"QA CHEATS   "
    buf[0xac:0xb0]=b"QACH"
    buf[0xb0:0xb2]=b"00"
    buf[0xb2]=0x96
    buf[0xbd]=(-0x19-sum(buf[0xa0:0xbd]))&255
    assert len(buf)==512 and (sum(buf[0xa0:0xbe])+0x19)%256==0
    return bytes(buf)


def label(i):
    return f"QA Local Row {i:02d}"


def fixture_catalog():
    body=[f"cheats = {ROWS}"]
    for i in range(ROWS):
        body.extend((f'cheat{i}_desc = "{label(i)}"',
                     f'cheat{i}_code = "{0x82000100+2*i:08X} {i+1:04X}"',
                     f'cheat{i}_enable = false'))
    return "\n".join(body)+"\n"


def write_fixtures(directory):
    directory.mkdir(parents=True,exist_ok=True)
    rom=directory/"MakerCheatQA.gba"
    cht=directory/"MakerCheatQA.cht"
    rom.write_bytes(fixture_rom())
    cht.write_text(fixture_catalog(),encoding="ascii")
    return rom,cht


def pack(args,temp,rom):
    sha=hashlib.sha256(args.maker.read_bytes()).hexdigest()
    if sha!=args.sha256.lower():raise AssertionError("Maker differs from supplied published SHA-256")
    bt=args.sdk/"build-tools/35.0.0"
    aapt=bt/"aapt2"
    signer=bt/"apksigner"
    def metadata(apk):
        return subprocess.check_output([str(aapt),"dump","badging",str(apk)],text=True,timeout=20)
    version=args.maker_version
    version_code=VERSIONS[version]
    expected=f"package: name='{MAKER}' versionCode='{version_code}' versionName='{version}'"
    assert expected in metadata(args.maker),"Maker release metadata does not match requested version"
    subprocess.run([str(signer),"verify",str(args.maker)],check=True,timeout=30)
    template=temp/"embedded-player.apk"
    with zipfile.ZipFile(args.maker) as z:
        entry=z.getinfo("assets/player.apk")
        assert 100_000<=entry.file_size<=16*1024*1024
        template.write_bytes(z.read(entry))
    template_meta=metadata(template)
    assert (f"versionName='{version}'" in template_meta
            and f"versionCode='{version_code}'" in template_meta
            and "package: name='app.gbamaker.game.g0000000000000000'" in template_meta)
    lab_key=temp/"ephemeral.p12"
    subprocess.run([args.keytool,"-genkeypair","-keyalg","RSA","-keysize","2048","-alias","fixture",
                    "-dname","CN=MakerDisposableCheatsLab","-validity","1","-storetype","PKCS12",
                    "-keystore",str(lab_key),"-storepass","LocalQATestOnly"],
                   check=True,timeout=35,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    m=ROOT/"maker/src/main/java/app/gbamaker/maker"
    classes=temp/"classes"
    classes.mkdir()
    sign_lib=bt/"lib/apksigner.jar"
    subprocess.run([args.java,"-m","jdk.compiler/com.sun.tools.javac.Main","-source","8","-target","8",
                    "-cp",str(sign_lib),"-d",str(classes),str(m/"PackageId.java"),
                    str(m/"TemplateApk.java"),str(ROOT/"experiments/link-serial-only/LinkFixtureApk.java")],
                   check=True,timeout=30)
    apk=temp/"authored-cheat-player-qa.apk"
    package=subprocess.check_output([args.java,"-cp",str(classes)+os.pathsep+str(sign_lib),
                    "app.gbamaker.maker.LinkFixtureApk",str(template),str(rom),str(lab_key),str(apk)],
                   text=True,timeout=50).strip()
    expected_id="app.gbamaker.game.g"+hashlib.sha256(rom.read_bytes()).hexdigest()[:16]
    assert package==expected_id and f"package: name='{package}'" in metadata(apk)
    subprocess.run([str(bt/"zipalign"),"-c","-P","16","4",str(apk)],check=True,timeout=20)
    print(f"PASS release {version} Player template packaged intact with authored ROM and disposable signature",flush=True)
    return apk,package


def norm(s):
    return (s or "").strip().casefold()


def rect(n):
    b=tuple(map(int,re.findall(r"-?\d+",n.get("bounds",""))))
    return b if len(b)==4 and b[2]>b[0] and b[3]>b[1] else None


def fully_visible(node):
    box=rect(node)
    return (box is not None and 0<=box[0]<box[2]<=LANDSCAPE[0]
            and 0<=box[1]<box[3]<=LANDSCAPE[1])


def actionable(node):
    return fully_visible(node) and node.get("enabled")=="true" and node.get("clickable")=="true"


def immersive_confirmation(nodes):
    # Framework Android 9's ImmersiveModeConfirmation inflates R.id.ok.
    # This predicate is necessary but NOT sufficient; require its exact
    # WindowManager title and verify that Player remains resumed.
    found=[n for n in nodes if n.get("package") in ("android","com.android.systemui")
           and n.get("resource-id")=="android:id/ok"
           and n.get("class")=="android.widget.Button" and actionable(n)]
    return found[0] if len(found)==1 else None


def png_viewport(data):
    # UiAutomator's accessibility bounds can expose only virtual toolbar
    # buttons. Use the compositor's own display dimensions, not a UI node.
    if len(data)<33 or data[:16]!=b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR":
        raise ValueError("Android screenshot has no full PNG header")
    if zlib.crc32(data[12:29])!=struct.unpack_from(">I",data,29)[0]:
        raise ValueError("Android screenshot header checksum failed")
    w,h=struct.unpack_from(">II",data,16)
    if not(1<=w<=4096 and 1<=h<=4096):
        raise ValueError("Android screenshot dimensions are not plausible")
    return w,h


def window_override(raw, *, density=False):
    pattern=r"^Override density:[ \t]*(\d+)[ \t]*\r?$" if density else (
        r"^Override size:[ \t]*(\d+)x(\d+)[ \t]*\r?$")
    values=re.findall(pattern,raw,re.M)
    if len(values)!=1:
        return None
    return int(values[0]) if density else tuple(map(int,values[0]))


def logical_viewport(raw):
    # AOSP Pie InputReaderConfiguration::dumpViewport prints one internal,
    # one external and maybe virtual viewports. Only internal display 0
    # describes the physical built-in screen's *logical* coordinate space.
    pattern=(r"^[ \t]*ViewportInternal:[ \t]*\r?\n[ \t]*Viewport:[ \t]*"
             r"displayId=0,\s*orientation=(\d+),[^\n]*?\blogicalFrame=\["
             r"(-?\d+),\s*(-?\d+),\s*(-?\d+),\s*(-?\d+)\]")
    matches=re.findall(pattern,raw,re.M)
    if len(matches)!=1:
        return None
    orientation,x,y,right,bottom=map(int,matches[0])
    if (x,y)!=(0,0) or not(1<=right<=4096 and 1<=bottom<=4096):
        return None
    return (right,bottom,orientation)


def compact_viewport(size,density,dump):
    return (window_override(size)==(400,720) and window_override(density,density=True)==160
            and logical_viewport(dump) in ((720,400,1),(720,400,3)))


def saved_hub_state(nodes,package):
    # Only summarize the authored fixture and known application states;
    # never log arbitrary UI text or take screenshots.
    names={norm(n.get("text")) for n in nodes if n.get("package")==package and fully_visible(n)}
    if "trucos" in names and "importar" in names:
        if "aún no hay trucos guardados." in names:return "hub-empty"
        if norm(label(0)) in names:return "hub-first-row"
        if any(norm(label(i)) in names for i in range(1,ROWS)):return "hub-scrolled"
        return "hub-no-visible-fixture-rows"
    if "guardar apagados" in names:
        return "chooser-still-visible"
    if "menú del juego" in names:return "returned-to-menu"
    if "¿la lista es para esta edición?" in names:return "returned-to-import-warning"
    return "transition-or-window-unavailable"


def saved_row_state(tree,package,name):
    parents={child:parent for parent in tree.iter() for child in parent}
    named=[n for n in tree.iter("node") if n.get("package")==package and
           n.get("text")==name and fully_visible(n)]
    if len(named)!=1:
        return ("missing" if not named else "ambiguous"),None,None
    target=named[0]
    row=target
    listbox=None
    while (parent:=parents.get(row)) is not None:
        if parent.get("package")!=package:break
        if parent.get("class")=="android.widget.ListView":
            listbox=rect(parent) if fully_visible(parent) else None
            break
        row=parent
    if listbox is None:return "outside-list",None,None
    state=[]
    for child in row.iter("node"):
        if child.get("package")!=package or not fully_visible(child):continue
        a=rect(child)
        if not (listbox[0]<=a[0]<a[2]<=listbox[2] and listbox[1]<=a[1]<a[3]<=listbox[3]):
            continue
        text=" ".join((child.get("text") or child.get("content-desc") or "").split())
        if text.startswith("Apagado · "):state.append("off")
        elif text.startswith("Activo · "):state.append("active")
        elif text.startswith("QA Local Row ") and text!=name:
            return "ambiguous",None,None
    return (state[0] if len(state)==1 else "ambiguous" if state else "no-status"),rect(target),listbox


def saved_toggle_state(tree,package,name):
    # A title, checkbox and confirmed-state detail must belong to the same
    # generated Player row in the exact saved-cheats hub, never a dialog,
    # imported selection or foreign window.
    owned=[n for n in tree.iter("node") if n.get("package")==package and fully_visible(n)]
    words={norm(n.get("text")) for n in owned}
    if any(text.startswith("¿activar") or text in ("dejar apagado","activar") for text in words):
        return "activation-dialog",None
    if not {"trucos","importar"}<=words:
        return "not-saved-hub",None
    state,_,box=saved_row_state(tree,package,name)
    if state not in ("off","active"):return state,None
    parents={child:parent for parent in tree.iter() for child in parent}
    target=next(n for n in owned if n.get("text")==name)
    row=target
    while (parent:=parents.get(row)) is not None:
        if parent.get("package")!=package:return "foreign-row",None
        if parent.get("class")=="android.widget.ListView":break
        row=parent
    if parent is None:return "outside-list",None
    checkbox=[n for n in row.iter("node")
              if n.get("package")==package and n.get("class")=="android.widget.CheckBox"
              and n.get("content-desc")==name and n.get("checkable")=="true"]
    if len(checkbox)!=1:return ("missing-checkbox" if not checkbox else "ambiguous-checkbox"),None
    control=checkbox[0]
    if not actionable(control):return "checkbox-not-actionable",None
    a=rect(control)
    if not (box[0]<=a[0]<a[2]<=box[2] and box[1]<=a[1]<a[3]<=box[3]
            and a[2]-a[0]>=48 and a[3]-a[1]>=48):
        return "checkbox-clipped",control
    if control.get("checked")!=("true" if state=="active" else "false"):
        return "checkbox-detail-disagree",None
    return state,control


def toggle_alignment_swipe(control,list_box):
    a=rect(control)
    if (not a or not list_box or a[2]-a[0]<48
            or not (list_box[0]<=a[0]<a[2]<=list_box[2])):
        return None  # a vertical scroll cannot make a too-narrow target tappable
    top,bottom=list_box[1],list_box[3]
    if min(bottom,a[3])<=max(top,a[1]):
        return None
    # UIAutomator reports clipped bounds intersected with the list. Only
    # nudge the exact visible list if this short target touches one edge.
    at_top=a[1]<=top+12
    at_bottom=a[3]>=bottom-12
    if at_top==at_bottom:return None
    x=(list_box[0]+list_box[2])//2
    y=(top+bottom)//2
    delta=min(68,(bottom-top)//3)
    if delta<24:return None
    return ("shell","input","swipe",str(x),str(y),str(x),str(y+(delta if at_top else -delta)),"300")


def focus_marker(snapshot,package):
    value=next((line.split("=",1)[1].strip() for line in snapshot.splitlines()
                if line.lstrip().startswith("mCurrentFocus=")), None)
    if value in (None,"null"):return "unavailable"
    if re.fullmatch(r"Window\{[0-9a-f]+ u\d+ ImmersiveModeConfirmation\}",value,re.I):
        return "immersive-confirmation"
    if package+"/"+PLAYER in value or package+"/.DirectActivity" in value:return "player-direct"
    if re.search(r"(?:^|[\s{])"+re.escape(package)+r"(?=[/\s}]|$)",value):
        return "player-owned-other-window"
    if re.search(r"\b(?:Keyguard|StatusBar|NotificationShade)\b",value):
        return "system-ui"
    if re.search(r"\b(?:com\.android\.launcher3|com\.google\.android\.apps\.nexuslauncher)/",value):
        return "launcher"
    if "documentsui" in value.lower():return "documentsui"
    return "other-window"


def resumed_marker(snapshot,package):
    values=re.findall(r"(?m)^\s*(?:mResumedActivity\s*[:=]|topResumedActivity\s*=)\s*(.+)$",snapshot)
    if not values or all(value=="null" for value in values):return "unknown"
    if any(package+"/"+PLAYER in value or package+"/.DirectActivity" in value for value in values):
        return "player-direct"
    return "not-player-direct"


def process_ids(raw,package):
    # Distinguish "all gone" from an unavailable dump. Match the synthetic
    # Player's exact Linux process name; prefixes and sub-processes don't count.
    lines=(raw or "").splitlines()
    if not lines or lines[0].split()!=["PID","NAME"]:
        return None
    processes=set()
    for line in lines[1:]:
        values=line.split(maxsplit=1)
        if not values:
            continue
        if len(values)!=2 or not values[0].isdigit():
            return None
        if values[1]==package:
            processes.add(int(values[0]))
    return processes


def crash_marker(snapshot,package):
    owner=re.escape(package)+r"(?=[,\s]|$)"
    if re.search(r"^Process:\s*"+owner,snapshot,re.M):return "java-record"
    if re.search(r">>>\s*"+re.escape(package)+r"\s*<<<",snapshot):return "native-record"
    return "no-matching-record"


class PlayerDevice(cover.Device):
    def lab_output(self,*args):
        try:
            return self.run(*args,timeout=8)
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
            return None

    def current_focus(self):
        raw=self.lab_output("shell","dumpsys","window","windows")
        return focus_marker(raw or "",self.player)

    def resumed(self):
        return resumed_marker(self.lab_output("shell","dumpsys","activity","activities") or "",self.player)

    def dump(self):
        return self.fresh_ui_tree("/data/local/tmp/maker-player-cheats-dump.xml").findall(".//node")

    def viewport(self):
        until=time.monotonic()+15
        size=density=None
        for_read=None
        while time.monotonic()<until:
            a=self.lab_output("shell","wm","size") or ""
            b=self.lab_output("shell","wm","density") or ""
            c=self.lab_output("shell","dumpsys","input") or ""
            size=window_override(a)
            density=window_override(b,density=True)
            for_read=logical_viewport(c)
            if compact_viewport(a,b,c):
                return for_read[:2]
            time.sleep(.25)
        # On Android 9, SurfaceFlinger can return a scaled *physical* PNG.
        # This size is diagnostic only; never use it to satisfy the viewport.
        try:
            physical=png_viewport(subprocess.check_output(
                self.cmd+["exec-out","screencap","-p"],timeout=10))
        except (ValueError,subprocess.CalledProcessError,subprocess.TimeoutExpired):physical=None
        raise AssertionError(f"Expected logical 720x400 @160 with landscape rotation; "
                             f"wm_override={size}, density={density}, logical={for_read}, "
                             f"capture_dimensions={physical}")

    def wake(self):
        # The caller already attested this is a booted disposable API 28 AVD.
        # WAKEUP is idempotent; MENU (82) is a user action in the foreground app.
        self.run("shell","svc","power","stayon","true",timeout=8)
        self.run("shell","input","keyevent","224",timeout=8)
        self.lab_output("shell","wm","dismiss-keyguard")

    def wait_processes(self,expected,previous=frozenset()):
        deadline=time.monotonic()+12
        while time.monotonic()<deadline:
            found=process_ids(self.lab_output("shell","ps","-A","-o","PID,NAME"),self.player)
            if found is not None:
                if expected=="stopped" and not found:return found
                if expected=="new" and len(found)==1 and found.isdisjoint(previous):return found
            time.sleep(.25)
        raise AssertionError(f"Expected synthetic Player process state {expected}; {self.diagnostic()}")

    def diagnostic(self):
        focus=self.current_focus()
        resumed=self.resumed()
        policy=self.lab_output("shell","dumpsys","window","policy") or ""
        keyguard=next((v for v in ("showing","not-showing")
                      if re.search(r"(?m)^\s*(?:mShowingLockscreen|mKeyguardShowing)="
                                   +("true" if v=="showing" else "false")+r"\s*$",policy)),"unknown")
        names=self.lab_output("shell","ps","-A","-o","NAME")
        process="unknown" if names is None else "running" if self.player in (
            line.strip() for line in names.splitlines()) else "absent"
        crash=self.lab_output("logcat","-b","crash","-d","-t","120","-v","raw")
        crash_state="unavailable" if crash is None else crash_marker(crash,self.player)
        frames=self.lab_output("shell","dumpsys","gfxinfo",self.player) or ""
        frame_count=re.search(r"(?m)^Total frames rendered:\s*(\d+)\s*$",frames)
        gfx="unknown" if frame_count is None else "android-window-drawn" if int(frame_count[1]) else "not-drawn"
        own=set()
        try:
            for n in self.dump():
                if n.get("package")!=self.player or not rect(n):continue
                own.add("player-accessibility-tree")
                for label,marker in (("Menú del juego","toolbar"),("Controles táctiles","controls"),
                                     ("Cerrar menú del juego","menu-dialog")):
                    if self.word(label)(n):own.add(marker)
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
            own.add("uia-unavailable")
        ui=",".join(sorted(own)) or "no-player-nodes"
        return f"focus={focus}, resumed={resumed}, keyguard={keyguard}, process={process}, crash={crash_state}, gfx={gfx}, ui={ui}"

    def open(self,package):
        self.player=package
        start=self.run("shell","am","start","-W","-n",f"{package}/{PLAYER}",timeout=40)
        if re.search(r"(?m)^Status:\s*ok\s*$",start) is None:
            raise AssertionError(f"Player activity start not acknowledged; {self.diagnostic()}")
        print("PASS Player activity start acknowledged by Android",flush=True)
        self.wait_toolbar()

    def wait_toolbar(self, seconds=65, pause=time.sleep):
        # The API 28 fullscreen tutorial is a separate system window, not
        # evidence of either the app working or failing. Only acknowledge the
        # exact prompt surfaced by the framework, at most once per launch.
        # GitHub run 48480686903 did not identify its actual blocking window.
        deadline=time.monotonic()+seconds
        dismissed=False
        observed="unavailable"
        scans=0
        while time.monotonic()<deadline:
            focus=self.current_focus()
            observed=focus if focus!="unavailable" else observed
            try:
                nodes=self.dump()
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                pause(.25)
                continue
            scans+=1
            if focus=="immersive-confirmation":
                prompt=immersive_confirmation(nodes)
                if (prompt is not None and not dismissed
                    and self.resumed()=="player-direct" and self.current_focus()==focus):
                    self.click(prompt)
                    dismissed=True
                    print("Observed and acknowledged Android's fullscreen tutorial",flush=True)
            else:
                for node in nodes:
                    if (self.word("Menú del juego")(node) and actionable(node)
                       and self.resumed()=="player-direct" and self.current_focus() in
                           ("player-direct","player-owned-other-window")):
                        return node
            pause(.25)
        raise AssertionError(f"Actionable landscape Player toolbar missing ({scans} fresh scans, "
                             f"observed-focus={observed}); {self.diagnostic()}")

    def word(self,text):
        return lambda n:n.get("package")==self.player and norm(text) in (norm(n.get("text")),norm(n.get("content-desc")))

    def tap_player(self,text):
        self.click(self.finds(lambda n:self.word(text)(n) and fully_visible(n)
                              and n.get("enabled")=="true",label="visible enabled Player control"))

    def cheat_hub(self,shortcut=False):
        if shortcut:
            self.click(self.finds(lambda n:self.word("Abrir trucos")(n) and actionable(n),
                                  label="direct cheats toolbar shortcut"))
        else:
            self.click(self.wait_toolbar())
            nodes=self.menu_actions()
            self.click(nodes["Trucos"])
        self.finds(lambda n:self.word("Importar")(n) and actionable(n),label="cheats hub import control")
        if shortcut:
            print("PASS direct toolbar shortcut opens the saved cheats hub",flush=True)

    def menu_actions(self):
        def check(nodes):
            wanted=("Cerrar menú del juego","Trucos")
            found={label:next((n for n in nodes if self.word(label)(n) and actionable(n)),None)
                   for label in wanted}
            if any(n is None for n in found.values()):
                return None
            a,b=(rect(found[label]) for label in wanted)
            if min(a[2],b[2])>max(a[0],b[0]) and min(a[3],b[3])>max(a[1],b[1]):
                raise AssertionError("Menu close and cheats controls overlap in landscape")
            return found
        deadline=time.monotonic()+20
        while time.monotonic()<deadline:
            try:
                if (found:=check(self.dump())) is not None:
                    return found
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                pass
            time.sleep(.25)
        raise AssertionError(f"Compact game menu lacks visible cheats and close controls; {self.diagnostic()}")

    def await_saved_hub(self):
        until=time.monotonic()+40
        observed=set()
        while time.monotonic()<until:
            try:
                state=saved_hub_state(self.dump(),self.player)
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                state="transition-or-window-unavailable"
            observed.add(state)
            if state=="hub-first-row":
                return
            if state=="hub-scrolled":
                # The app's save completion opens a new hub. If the first
                # row is outside its viewport, look for it in the hub only.
                self.find_row(label(0),down=False)
                return
            if state in ("hub-empty","returned-to-menu","returned-to-import-warning"):
                raise AssertionError(f"Save finished without a populated saved hub: {state}")
            time.sleep(.25)
        raise AssertionError(f"Save did not reach the populated hub; states={','.join(sorted(observed))}; "
                             f"{self.diagnostic()}")

    def swipe_results(self,down=True):
        panes=[n for n in self.dump() if n.get("package")==self.player and
              n.get("class") in ("android.widget.ListView","android.widget.ScrollView")
              and n.get("scrollable")=="true" and fully_visible(n)]
        # Only scroll a visible, real list or ScrollView. Never swipe the canvas.
        if not panes:raise AssertionError("No bounded landscape results list can scroll")
        x1,y1,x2,y2=max((rect(n) for n in panes),key=lambda r:(r[2]-r[0])*(r[3]-r[1]))
        mid=(x1+x2)//2
        low=y1+(y2-y1)*4//5
        hi=y1+(y2-y1)//5
        start,end=(low,hi) if down else (hi,low)
        self.run("shell","input","swipe",str(mid),str(start),str(mid),str(end),"280")

    def find_row(self,text,down=True):
        for _ in range(18):
            for n in self.dump():
                if self.word(text)(n) and fully_visible(n):return n
            self.swipe_results(down=down)
        raise AssertionError("Synthetic late row unreachable by scrolling")

    def row_contains(self,name,*,checked=None,detail=None):
        f="/data/local/tmp/maker-player-cheats-dump.xml"
        tree=self.fresh_ui_tree(f)
        parents={child:parent for parent in tree.iter() for child in parent}
        for node in tree.iter("node"):
            if node.get("package")!=self.player or node.get("text")!=name:continue
            ancestor=node
            for _ in range(4):
                ancestor=parents.get(ancestor)
                if ancestor is None:break
                if checked is not None and ancestor.get("checkable")=="true":
                    return ancestor.get("checked")==str(checked).lower()
                if detail is not None:
                    found=any(child.get("text","").startswith(detail) for child in ancestor.iter("node"))
                    if found:
                        also_other=any(child.get("text","").startswith("QA Local Row ") and child.get("text")!=name
                                       for child in ancestor.iter("node"))
                        return not also_other
        return False

    def find_saved_off(self,name):
        observed=set()
        for _ in range(18):
            try:
                tree=self.fresh_ui_tree("/data/local/tmp/maker-player-cheats-dump.xml")
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                observed.add("snapshot-unavailable");time.sleep(.25);continue
            state,label_box,list_box=saved_row_state(tree,self.player,name)
            observed.add(state)
            if state=="off":return
            if state=="active":
                raise AssertionError(f"Saved fixture row {name} reports Activo")
            if state=="missing":
                self.swipe_results()
            elif state=="no-status" and (label_box[1]-list_box[1]<48 or list_box[3]-label_box[3]<48):
                # Name may be visible while its status is clipped. Only
                # nudge inside the exact list and never borrow a neighbor's
                # status. Never touch the row/activate a code.
                x=(list_box[0]+list_box[2])//2
                y=(list_box[1]+list_box[3])//2
                delta=54 if label_box[1]-list_box[1]<48 else -54
                if list_box[1]+8<y+delta<list_box[3]-8:
                    self.run("shell","input","swipe",str(x),str(y),str(x),str(y+delta),"300")
                else:time.sleep(.25)
            else:time.sleep(.25)
        raise AssertionError(f"No verified Apagado for {name}; observed={','.join(sorted(observed))}")

    def await_saved_toggle(self,name,expected,*,seconds=25,pause=time.sleep):
        until=time.monotonic()+seconds
        observed=set()
        nudges=0
        while time.monotonic()<until:
            try:
                tree=self.fresh_ui_tree("/data/local/tmp/maker-player-cheats-dump.xml")
                state,node=saved_toggle_state(tree,self.player,name)
                observed.add(state)
                if state=="activation-dialog":
                    raise AssertionError("One-touch cheat toggle opened an activation dialog")
                if state in (expected,"checkbox-clipped") and self.current_focus() in (
                        "player-direct","player-owned-other-window"):
                    if state==expected:return node
                    _,_,list_box=saved_row_state(tree,self.player,name)
                    if nudges<3 and (swipe:=toggle_alignment_swipe(node,list_box)) is not None:
                        self.run(*swipe)
                        nudges+=1
                        pause(.35)
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                observed.add("snapshot-unavailable")
            pause(.2)
        raise AssertionError(f"Expected one-touch cheat state {expected}, observed={','.join(sorted(observed))}; "
                             f"alignment-swipes={nudges}")

    def no_vacant_rows(self):
        nodes=self.dump()
        assert not any(re.search(r"(?:Nuevo grupo|Ranura vacía) *\d+",n.get("text",""),re.I)
                       for n in nodes if n.get("package")==self.player),"vacant cheat rows appear"
        return nodes


def batch_summary(selected):
    return f"{selected} elegidos · {ROWS} resultados"


def imported_selection(dev,cht_name,*,batch=False):
    dev.cheat_hub()
    dev.no_vacant_rows()
    dev.finds(dev.word("Aún no hay trucos guardados."),label="saved-only empty panel")
    dev.tap_player("Importar")
    dev.tap_player("Archivo RetroArch o mGBA")
    dev.tap_player("CodeBreaker")
    dev.click(dev.downloads(fixture_name=cht_name))
    dev.tap_player("Mostrar lista")
    dev.finds(dev.word("Trucos del archivo"),label="imported cheats chooser")
    # This is checked before any search edit or opening advanced filters.
    first=dev.no_vacant_rows()
    assert not any(n.get("class") in ("android.widget.Spinner","android.widget.EditText") and rect(n)
                   for n in first if n.get("package")==dev.player),"filters are expanded by default"
    assert any(dev.word(label(0))(n) and fully_visible(n) for n in first),(
        "first result is obscured at 720x400")
    result_views=[n for n in first if n.get("package")==dev.player
                  and n.get("class")=="android.widget.ListView" and fully_visible(n)]
    assert any(rect(n)[3]-rect(n)[1]>=48 for n in result_views),"compact results lost the visible list"
    dev.tap_player("Filtros")
    dev.finds(lambda n:n.get("package")==dev.player and n.get("class")=="android.widget.EditText",
              label="expanded name filter")
    dev.finds(dev.word("Formato del código"),label="expanded format filter")
    dev.tap_player("Ocultar filtros")
    print("PASS imported landscape chooser starts with results, no vacant slots or expanded format spinner",flush=True)

    if batch:
        save=dev.word("Guardar apagados")
        def summary(n):
            return dev.finds(dev.word(batch_summary(n)),label="exact selection count")
        summary(0)
        dev.finds(lambda n:save(n) and n.get("enabled")=="false",label="save disabled without selection")
        dev.tap_player("Seleccionar todos")
        summary(ROWS)
        dev.tap_player("Deseleccionar todos")
        summary(0)
        dev.finds(lambda n:save(n) and n.get("enabled")=="false",label="save disabled after clear")
        dev.tap_player("Seleccionar todos")
        summary(ROWS)
        dev.find_row(label(ROWS-1))
        assert dev.row_contains(label(ROWS-1),checked=True),"last batch result lost its check while scrolling"
        print("PASS landscape bulk selection: 0 → 24 → 0 → 24; last result checked after scrolling",flush=True)
        dev.click(dev.finds(lambda n:save(n) and actionable(n),label="visible actionable save for 24 selected"))
        print("Tapped Guardar apagados once; awaiting a populated saved hub",flush=True)
        return

    dev.click(dev.find_row(label(0)))
    last=dev.find_row(label(ROWS-1))
    assert rect(last)
    dev.click(last)
    dev.finds(lambda n:n.get("package")==dev.player and
              re.search(r"\b2\s*/\s*\d+\s+elegidos\b",n.get("text",""),re.I),
              label="both separated list selections retained")
    dev.find_row(label(0),down=False)
    assert dev.row_contains(label(0),checked=True),"first selection lost after scrolling away and back"
    print("PASS separate selections survive a real scroll down and back",flush=True)
    dev.tap_player("Guardar apagados")


def assert_saved_off(dev,*,batch=False):
    if batch:
        for i in (0,16,ROWS-1):
            dev.find_saved_off(label(i))
            dev.no_vacant_rows()
        return
    # Two named rows, each with its independently associated Apagado detail.
    # Never click Activar.
    nodes=dev.no_vacant_rows()
    visible={n.get("text","") for n in nodes if n.get("package")==dev.player and n.get("text","").startswith("QA Local Row ")}
    assert visible=={label(0),label(ROWS-1)},"saved hub owes exactly the two selected groups"
    for i in (0,ROWS-1):
        dev.find_saved_off(label(i))


def saved_filter(dev):
    title=dev.word("Trucos")
    field=lambda n:(n.get("package")==dev.player and n.get("class")=="android.widget.EditText"
                    and fully_visible(n))
    def sees(n):
        return lambda node:dev.word(label(n))(node) and fully_visible(node)
    dev.finds(lambda n:dev.word("Filtrar")(n) and actionable(n),label="collapsed saved filter toggle")
    assert not any(field(n) for n in dev.dump()),"saved filter expanded by default"
    dev.tap_player("Filtrar")
    dev.click(dev.finds(field,label="saved filter text editor"))
    dev.finds(lambda n:field(n) and n.get("focused")=="true",label="focused saved filter")
    if not dev.input_method_visible() is True:
        until=time.monotonic()+9
        while time.monotonic()<until and dev.input_method_visible() is not True:
            time.sleep(.25)
    assert dev.input_method_visible() is True,"keyboard never opened; compact typing untested"
    # These two ASCII digits uniquely match QA Local Row 23. No remote input.
    dev.run("shell","input","text","23")
    dev.finds(lambda n:field(n) and n.get("text")=="23" and n.get("focused")=="true",
              label="typed exact saved filter")
    dev.finds(sees(ROWS-1),label="matching last saved row remains visible while typing")
    nodes=dev.dump()
    assert dev.input_method_visible() is True and any(sees(ROWS-1)(n) for n in nodes),(
        "saved result must be visible in a fresh snapshot while the keyboard is open")
    assert not any(sees(0)(n) for n in nodes),"saved filter showed an unmatched row"
    close=dev.word("Cerrar teclado y volver a las acciones")
    done=next((n for n in nodes if close(n) and actionable(n)),None)
    if done is not None:
        dev.click(done)
    elif dev.current_focus() in ("player-direct","player-owned-other-window") and dev.input_method_visible() is True:
        # On platforms that still have height for the main toolbar, there is
        # no compact Listo button. Android Back dismisses the observed IME only.
        dev.back()
    else:
        raise AssertionError("No verified way to dismiss the Player keyboard")
    until=time.monotonic()+10
    while time.monotonic()<until and dev.input_method_visible() is not False:time.sleep(.25)
    assert dev.input_method_visible() is False,"saved filter keyboard stayed open"
    dev.finds(title,label="saved cheats hub restored")
    dev.finds(sees(ROWS-1),label="filtered last saved row survives keyboard dismissal")
    dev.tap_player("Ocultar filtro")
    dev.find_row(label(0),down=False)
    dev.find_saved_off(label(0))
    assert not any(field(n) for n in dev.dump()),"saved filter editor stayed visible"
    print("PASS saved filter compact typing → visible result → close keyboard → restore complete library",flush=True)


def one_touch_cheats(dev):
    name=label(0)
    dev.find_row(name,down=False)
    # Exactly one ADB tap in each direction. The next operation is a fresh
    # observation, not another tap or a click on a confirmation dialog.
    off=dev.await_saved_toggle(name,"off")
    dev.click(off)
    active=dev.await_saved_toggle(name,"active")
    dev.click(active)
    off=dev.await_saved_toggle(name,"off")
    print("PASS one touch activates and one touch disables the same saved code without a dialog",flush=True)
    # Start the restart test active; imported library stays saved but no cheat
    # should be armed by implicit startup in a different Player process.
    dev.click(off)
    dev.await_saved_toggle(name,"active")


def run(args):
    if os.name!="posix" or not os.access("/dev/kvm",os.R_OK|os.W_OK):
        raise RuntimeError("KVM host unavailable; no Android Players were run")
    if not re.fullmatch(r"emulator-\d+",args.serial):
        raise RuntimeError("Select an isolated emulator-NNNN; physical devices not supported")
    dev=PlayerDevice(args.adb,args.serial)
    assert dev.run("shell","getprop","ro.kernel.qemu")=="1"
    assert dev.run("shell","getprop","ro.build.version.sdk")=="28"
    assert dev.run("shell","getprop","sys.boot_completed")=="1"
    with tempfile.TemporaryDirectory(prefix="maker-player-cheats-") as raw:
        work=Path(raw)
        rom,cht=write_fixtures(work)
        apk,package=pack(args,work,rom)
        existing=dev.run("shell","pm","list","packages",package).splitlines()
        if f"package:{package}" in existing:raise RuntimeError("Use a fresh guest; Player already installed")
        dev.run("shell","svc","wifi","disable")
        dev.run("shell","svc","data","disable")
        dev.run("shell","wm","size","400x720")
        dev.run("shell","wm","density","160")
        dev.wake()
        dev.run("shell","settings","put","secure","show_ime_with_hard_keyboard","1")
        dev.run("shell","mkdir","-p","/sdcard/Download")
        dev.run("push",str(cht),"/sdcard/Download/"+cht.name)
        dev.run("install","--no-streaming",str(apk),timeout=120)
        dev.open(package)
        actual=dev.viewport()
        assert actual==LANDSCAPE,f"Expected 720x400 Player display; actual display dimensions {actual}"
        print("PASS actionable Player toolbar and logical 720x400 landscape at 160 dpi",flush=True)
        dev.screen=actual
        batch=VERSIONS[args.maker_version]>=VERSIONS["0.1.17"]
        imported_selection(dev,cht.name,batch=batch)
        # Wait for the import to commit; no force-stop during async validation.
        dev.await_saved_hub()
        assert_saved_off(dev,batch=batch)
        quick_toggle=VERSIONS[args.maker_version]>=VERSIONS["0.1.24"]
        if quick_toggle:one_touch_cheats(dev)
        previous=dev.wait_processes("new") if VERSIONS[args.maker_version]>=VERSIONS["0.1.22"] else None
        dev.run("shell","am","force-stop",package)
        if previous is not None:
            dev.wait_processes("stopped",previous)
        dev.open(package)
        if previous is not None:
            dev.wait_processes("new",previous)
            print("PASS force-stop removed the original Player process; fresh Player process after launch",flush=True)
        dev.cheat_hub(shortcut=quick_toggle)
        if quick_toggle:
            # Observe the first row at the newly opened hub boundary, before
            # visiting rows 16 and 23 and scrolling back through the library.
            dev.await_saved_hub()
            dev.await_saved_toggle(label(0),"off")
            print("PASS previously active code is saved but unchecked in a new process",flush=True)
        assert_saved_off(dev,batch=batch)
        if batch:
            print("PASS saved-off library exceeds 16: first, 17th and last remain off after force-stop",flush=True)
        else:
            print("PASS reopening generated Player preserves only saved groups, still off",flush=True)
        if VERSIONS[args.maker_version]>=VERSIONS["0.1.19"]:
            # Put the filter at the start of a new hub so the compact test
            # actually exercises the filter, not an inherited scroll offset.
            dev.find_row(label(0),down=False)
            saved_filter(dev)


def self_test():
    rom=fixture_rom()
    assert rom[0xa0:0xac]==b"QA CHEATS   " and rom[0xac:0xb0]==b"QACH"
    assert struct.unpack_from("<I",rom,0xc0)[0]==0xeafffffe
    catalog=fixture_catalog()
    names=re.findall(r'^cheat[0-9]+_desc = "([^"]+)"$',catalog,re.M)
    codes=re.findall(r'^cheat[0-9]+_code = "(8[0-9A-F]{7}) ([0-9A-F]{4})"$',catalog,re.M)
    assert len(names)==len(codes)==ROWS and len(set(names))==ROWS and len(set(codes))==ROWS
    for i,(a,v) in enumerate(codes):
        addr=int(a,16)&0x0fffffff
        assert 0x02000000<=addr<=0x0203fffe and addr%2==0 and int(v,16)==i+1
    assert catalog.count("_enable = false")==ROWS and "_enable = true" not in catalog
    assert [batch_summary(n) for n in (0,ROWS)]==["0 elegidos · 24 resultados","24 elegidos · 24 resultados"]
    package="app.gbamaker.game.g0000000000000000"
    assert focus_marker(f"  mCurrentFocus=Window{{aaa u0 {package}/{PLAYER}}}",package)=="player-direct"
    assert focus_marker("  mCurrentFocus=Window{aaa u0 com.android.systemui/StatusBar}",package)=="system-ui"
    assert focus_marker("  mCurrentFocus=Window{aaa u0 com.android.launcher3/.Launcher}",package)=="launcher"
    assert focus_marker("  mCurrentFocus=null",package)=="unavailable"
    assert resumed_marker(f"mResumedActivity: ActivityRecord{{123 u0 {package}/{PLAYER} t3}}",package)=="player-direct"
    assert resumed_marker("topResumedActivity=null",package)=="unknown"
    assert resumed_marker("mResumedActivity: ActivityRecord{123 u0 other/.Main t3}",package)=="not-player-direct"
    assert crash_marker(f"Process: {package}, PID: 42",package)=="java-record"
    assert crash_marker(f"pid: 42, tid: 43 >>> {package} <<<",package)=="native-record"
    assert crash_marker(f"Process: {package}extra, PID: 42",package)=="no-matching-record"
    assert focus_marker("  mCurrentFocus=Window{2a9 u0 ImmersiveModeConfirmation}",package)=="immersive-confirmation"
    assert focus_marker("  mCurrentFocus=Window{2a9 u0 fake/ImmersiveModeConfirmation}",package)=="other-window"
    assert focus_marker(f"  mCurrentFocus=Window{{a2 u0 {package}/.Dialog}}",package)=="player-owned-other-window"
    okay=ET.Element("node",{"package":"android","resource-id":"android:id/ok","class":"android.widget.Button",
                            "enabled":"true","clickable":"true","bounds":"[330,140][390,188]"})
    assert immersive_confirmation([okay]) is okay
    assert immersive_confirmation([okay,okay]) is None
    assert immersive_confirmation([ET.Element("node",dict(okay.attrib, package=package))]) is None
    assert immersive_confirmation([ET.Element("node",dict(okay.attrib, bounds="[-5,140][20,188]"))]) is None
    toolbar=ET.Element("node",{"package":package,"content-desc":"Menú del juego","enabled":"true",
                              "clickable":"true","bounds":"[336,0][384,48]"})
    class ScriptedStartup(PlayerDevice):
        def __init__(self,focus):
            self.player=package;self.focus=focus;self.clicked=[];self.iteration=0
        def current_focus(self):return self.focus
        def resumed(self):return "player-direct"
        def dump(self):
            self.iteration+=1
            if self.iteration==1:raise ET.ParseError("API 28 null root")
            return [okay,toolbar]
        def click(self,n):
            self.clicked.append(n);self.focus="player-direct"
        def diagnostic(self):return "mocked known states only"
    blocked=ScriptedStartup("immersive-confirmation")
    assert blocked.wait_toolbar(seconds=2) is toolbar and blocked.clicked==[okay]
    unrelated=ScriptedStartup("other-window")
    try:
        unrelated.wait_toolbar(seconds=.02,pause=lambda _:None)
        raise AssertionError("an unrelated foreground window incorrectly passed")
    except AssertionError as failure:
        assert str(failure).startswith("Actionable landscape Player toolbar missing")
    assert unrelated.clicked==[]
    assert ScriptedStartup("player-direct").wait_toolbar(seconds=2) is toolbar
    def header(w,h):
        block=b"IHDR"+struct.pack(">IIBBBBB",w,h,8,6,0,0,0)
        return b"\x89PNG\r\n\x1a\n"+struct.pack(">I",13)+block+struct.pack(">I",zlib.crc32(block))
    assert png_viewport(header(720,400))==LANDSCAPE
    assert png_viewport(header(400,720))!=LANDSCAPE
    for invalid in (header(720,400)[:-1],header(0,720),header(720,400)[:-1]+b"\x00",
                    b"[336,0][384,48]"):
        try:
            png_viewport(invalid)
            raise AssertionError("invalid compositor input accepted")
        except ValueError:
            pass
    # Reconstructed from android-vts-9.0_r4 InputReaderConfiguration::dump;
    # physical planes deliberately use captured 1920x1080 device geometry.
    size="Physical size: 1080x1920\nOverride size: 400x720\n"
    density="Physical density: 440\nOverride density: 160\n"
    pie=("Input Reader State:\n  Configuration:\n    ViewportInternal:\n"
         "      Viewport: displayId=0, orientation=1, uniqueId='local:0', logicalFrame=[0, 0, 720, 400], "
         "physicalFrame=[0, 7, 1920, 1073], deviceSize=[1920, 1080]\n    ViewportExternal:\n"
         "      Viewport: displayId=-1, orientation=0, uniqueId='', logicalFrame=[0, 0, 0, 0], "
         "physicalFrame=[0, 0, 0, 0], deviceSize=[0, 0]\n")
    assert compact_viewport(size,density,pie) and logical_viewport(pie)==(720,400,1)
    assert compact_viewport(size,density,pie.replace("orientation=1","orientation=3"))
    assert compact_viewport(size,density,pie.replace("\n","\r\n"))
    for bad in (pie.replace("orientation=1","orientation=0"),
                pie.replace("720, 400","400, 720"),pie.replace("720, 400","1920, 1080"),
                pie.replace("displayId=0","displayId=2"),
                pie.replace("0, 0, 720, 400","1, 0, 721, 400"),
                pie.replace("ViewportInternal","ViewportVirtual"),
                pie + pie):
        assert not compact_viewport(size,density,bad)
    assert not compact_viewport("Physical size: 400x720",density,pie)
    assert not compact_viewport(size,"Physical density: 160",pie)
    assert not compact_viewport(size,density.replace("160","240"),pie)
    assert not compact_viewport(size+size,density,pie)
    def known(*words,owner=package):
        return [ET.Element("node",{"package":owner,"text":text,"bounds":"[10,10][120,48]"})
                for text in words]
    for expected,words in (
            ("chooser-still-visible",("Trucos del archivo","Guardar apagados",label(0))),
            ("transition-or-window-unavailable",()),
            ("returned-to-menu",("Menú del juego","Trucos")),
            ("returned-to-import-warning",("¿La lista es para esta edición?",)),
            ("hub-empty",("Trucos","Importar","Aún no hay trucos guardados.")),
            ("hub-no-visible-fixture-rows",("Trucos","Importar")),
            ("hub-scrolled",("Trucos","Importar",label(16))),
            ("hub-first-row",("Trucos","Importar",label(0)))):
        assert saved_hub_state(known(*words),package)==expected
    assert saved_hub_state(known("Trucos","Importar",label(0),owner="other"),package)=="transition-or-window-unavailable"
    class ScriptedSave(PlayerDevice):
        def __init__(self,frames):
            self.player=package;self.frames=iter(frames);self.scrolled=[]
        def dump(self):return next(self.frames)
        def find_row(self,name,down=True):
            self.scrolled.append((name,down))
    for last,scrolled in ((label(0),[]),(label(16),[(label(0),False)])):
        save_path=ScriptedSave([known("Trucos del archivo","Guardar apagados"),[],
                               known("Trucos","Importar",last)])
        save_path.await_saved_hub()
        assert save_path.scrolled==scrolled
    for text in (("Trucos","Importar","Aún no hay trucos guardados."),("Menú del juego","Trucos")):
        fail=ScriptedSave([known(*text)])
        try:
            fail.await_saved_hub()
            raise AssertionError("failed or canceled save accepted")
        except AssertionError as error:
            assert str(error).startswith("Save finished without a populated saved hub")
        assert fail.scrolled==[]
    assert VERSIONS["0.1.22"]==23 and VERSIONS["0.1.23"]==24
    sample=lambda *lines:"PID NAME\n" + "\n".join(lines)
    assert process_ids(sample(f"31 {package}",f"44 {package}:aux",f"51 {package}longer","12 worker name with spaces"),package)=={31}
    assert process_ids(sample(f"44 {package}:aux","12 init"),package)==set()
    assert process_ids(sample("bad log"),package) is None and process_ids(None,package) is None
    class ScriptedProcess(PlayerDevice):
        def __init__(self,frames):
            self.player=package;self.frames=iter(frames)
        def lab_output(self,*_):return next(self.frames)
    assert ScriptedProcess([None,sample(f"31 {package}"),sample("12 init")]).wait_processes(
        "stopped",{31}) == set()
    assert ScriptedProcess([sample(f"31 {package}"),sample(f"47 {package}")]).wait_processes(
        "new",{31})=={47}
    def saved_tree(detail=None,*,owner=package,extra=""):
        return ET.fromstring(f"""<hierarchy><node package='{package}' class='android.widget.ListView' bounds='[10,80][710,340]'>
          <node package='{package}' bounds='[10,90][710,150]'><node package='{package}' text='{label(0)}' bounds='[18,105][150,126]'/>
          {f"<node package='{owner}' text='{detail}' bounds='[18,128][240,150]'/>" if detail else ""}</node>
          <node package='{package}' bounds='[10,151][710,211]'><node package='{package}' text='{label(1)}' bounds='[18,154][150,176]'/>
          <node package='{package}' text='Apagado · Local' bounds='[18,180][170,200]'/></node>{extra}</node></hierarchy>""")
    name=label(0)
    assert saved_row_state(saved_tree("Apagado · Local"),package,name)[0]=="off"
    assert saved_row_state(saved_tree("Activo · Local"),package,name)[0]=="active"
    assert saved_row_state(saved_tree(),package,name)[0]=="no-status" # not neighbor's off
    assert saved_row_state(saved_tree("Apagado · Local",owner="foreign"),package,name)[0]=="no-status"
    outside=saved_tree("Apagado · Local")
    next(n for n in outside.iter("node") if n.get("text")=="Apagado · Local").set("bounds","[18,328][240,356]")
    assert saved_row_state(outside,package,name)[0]=="no-status"
    assert saved_row_state(saved_tree("Apagado · Local"),package,label(23))[0]=="missing"
    class ScriptedRow(PlayerDevice):
        def __init__(self,frames):
            self.player=package;self.frames=iter(frames);self.swipes=[]
        def fresh_ui_tree(self,_):return next(self.frames)
        def run(self,*args):self.swipes.append(args)
    clipped=ScriptedRow([saved_tree(),saved_tree("Apagado · Local")])
    clipped.find_saved_off(name)
    assert len(clipped.swipes)==1 and clipped.swipes[0][:3]==("shell","input","swipe")
    active=ScriptedRow([saved_tree("Activo · Local")])
    try:
        active.find_saved_off(name)
        raise AssertionError("active fixture row accepted")
    except AssertionError as error:
        assert str(error).endswith("reports Activo")
    assert active.swipes==[]
    def toggle_tree(detail,checked,*,extra="",owner=package):
        base=saved_tree(detail,extra=extra)
        for title in ("Trucos","Importar"):
            ET.SubElement(base,"node",{"package":package,"text":title,"bounds":"[1,2][75,60]"})
        row=next(n for n in base.iter("node") if n.get("bounds")=="[10,90][710,150]")
        ET.SubElement(row,"node",{"package":owner,"class":"android.widget.CheckBox","content-desc":name,
                                "checkable":"true","checked":checked,"enabled":"true","clickable":"true",
                                "bounds":"[400,90][448,138]"})
        return base
    assert saved_toggle_state(toggle_tree("Activo · Local","true"),package,name)[0]=="active"
    assert saved_toggle_state(toggle_tree("Apagado · Local","false"),package,name)[0]=="off"
    assert saved_toggle_state(toggle_tree("Activo · Local","false"),package,name)[0]=="checkbox-detail-disagree"
    assert saved_toggle_state(toggle_tree("Apagado · Local","false",owner="foreign"),package,name)[0]=="missing-checkbox"
    clipped_toggle=toggle_tree("Apagado · Local","false")
    next(n for n in clipped_toggle.iter("node") if n.get("class")=="android.widget.CheckBox").set(
        "bounds","[400,90][447,138]")
    assert saved_toggle_state(clipped_toggle,package,name)[0]=="checkbox-clipped"
    def position_toggle(a):
        position=toggle_tree("Apagado · Local","false")
        node=next(n for n in position.iter("node") if n.get("class")=="android.widget.CheckBox")
        node.set("bounds",a)
        return position,node
    pane=(10,80,710,340)
    top_clipped,top=position_toggle("[400,80][448,120]")
    bottom_clipped,bottom=position_toggle("[400,300][448,340]")
    swipe_top=toggle_alignment_swipe(top,pane)
    swipe_bottom=toggle_alignment_swipe(bottom,pane)
    assert swipe_top==("shell","input","swipe","360","210","360","278","300")
    assert swipe_bottom==("shell","input","swipe","360","210","360","142","300")
    assert toggle_alignment_swipe(position_toggle("[400,80][447,120]")[1],pane) is None
    assert toggle_alignment_swipe(position_toggle("[400,119][448,148]")[1],pane) is None
    assert toggle_alignment_swipe(position_toggle("[400,350][448,399]")[1],pane) is None
    class AlignCue(PlayerDevice):
        def __init__(self,frames):self.player=package;self.frames=iter(frames);self.gestures=[]
        def fresh_ui_tree(self,_):return next(self.frames)
        def current_focus(self):return "player-direct"
        def run(self,*args):self.gestures.append(args)
    guided=AlignCue([top_clipped,toggle_tree("Apagado · Local","false")])
    assert guided.await_saved_toggle(name,"off",pause=lambda _:None).get("checked")=="false"
    assert guided.gestures==[swipe_top]  # one swipe, never a blind tap
    dialog=toggle_tree("Apagado · Local","false",extra=f"<node package='{package}' text='¿Activar código?' bounds='[1,2][60,40]'/>")
    assert saved_toggle_state(dialog,package,name)[0]=="activation-dialog"
    class OneTouch:
        def __init__(self):self.checked=False;self.calls=[]
        def find_row(self,row,down):assert row==name and down is False
        def await_saved_toggle(self,row,state):
            assert row==name and (state=="active")==self.checked
            self.calls.append(("observe",state))
            return state
        def click(self,current):
            assert (current=="active")==self.checked
            self.calls.append(("touch",current));self.checked=not self.checked
    fake=OneTouch()
    one_touch_cheats(fake)
    assert fake.calls==[("observe","off"),("touch","off"),("observe","active"),
                        ("touch","active"),("observe","off"),("touch","off"),("observe","active")]
    print("PASS authored ROM, 24 disabled WRAM-only entries, safe startup diagnostics; no Android ran")


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--fixture-dir",type=Path)
    p.add_argument("--disposable-avd",action="store_true")
    p.add_argument("--serial")
    p.add_argument("--maker",type=Path)
    p.add_argument("--maker-version",choices=VERSIONS,default="0.1.15")
    p.add_argument("--sha256")
    p.add_argument("--sdk",type=Path,default=os.environ.get("ANDROID_SDK_ROOT") or os.environ.get("ANDROID_HOME"))
    p.add_argument("--adb",default="adb")
    p.add_argument("--java",default="java")
    p.add_argument("--keytool",default="keytool")
    args=p.parse_args()
    if args.self_test:self_test();return
    if args.fixture_dir:write_fixtures(args.fixture_dir);return
    if not (args.disposable_avd and args.serial and args.maker and args.sha256 and args.sdk):
        p.error("set --disposable-avd, --serial, --maker, --sha256 and --sdk")
    run(args)


if __name__=="__main__":
    main()
