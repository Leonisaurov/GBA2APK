#!/usr/bin/env python3
"""Opt-in Factory UI -> SAF -> APK check -> existing Android child smoke."""
import hashlib
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile

HERE=Path(__file__).resolve().parent
ROOT=HERE.parents[1]
SERIAL="emulator-5554"
AVD="gba2apk-smoke"
FACTORY="com.gba2apk.factory"
FACTORY_COMPONENT=FACTORY+"/.FactoryActivity"
DOCS={"com.android.documentsui","com.google.android.documentsui"}
ROM_CONTROL="Usar ROM de demostración"
ROM_SELECTED="Demostración incluida (sin juego comercial)"
MODE_CONTROL="Generar sin incluir la ROM (experimental)"
PROFILE="Perfil: automático (sin ayudas específicas del cartucho)"
GENERATE="Generar APK"
EXPORT="Guardar APK"
TITLE="Juego-GBA.apk"
DOWNLOAD="/sdcard/Download/"+TITLE
UI_XML="/data/local/tmp/gba2apk-factory-ui.xml"

class Refusal(RuntimeError):
    pass

def require(ok,msg):
    if not ok: raise Refusal(msg)

def normalized(value):
    return " ".join(value.casefold().split())

def install_diagnostic(out,apk):
    # The fixed adb install command can include the runner's input path.
    # Report only its bounded stdout and redact that known local path.
    safe=out.replace(str(apk),"<synthetic-factory.apk>")
    safe=re.sub(r"(/[A-Za-z0-9_.@+=-]+)+\.apk\b","<apk-path>",safe)
    return repr(safe[-700:])

def run(*args,seconds=20,stdout_only=False):
    p=subprocess.run([str(a) for a in args],text=True,stdout=subprocess.PIPE,
                     stderr=subprocess.PIPE if stdout_only else subprocess.STDOUT,
                     check=False,timeout=seconds)
    if p.returncode!=0:
        detail=install_diagnostic(p.stdout,args[-1]) if stdout_only else p.stdout[-700:]
        raise Refusal(f"{args[0]} {args[1:3]} ({p.returncode}): {detail}")
    return p.stdout

def adb(*args,seconds=12,stdout_only=False):
    return run("adb","-s",SERIAL,*args,seconds=seconds,stdout_only=stdout_only)

def install_factory(apk):
    # adb can print a progress/banner line before its terminal Success.
    # Match that complete line, not the entire stdout (or a substring).
    out=adb("install",apk,seconds=40,stdout_only=True)
    lines=[s.strip() for s in out.splitlines() if s.strip()]
    require(bool(lines) and lines[-1]=="Success" and lines.count("Success")==1 and
            not any(s.startswith("Failure") for s in lines),
            "Factory install did not report exactly one terminal Success line: "+
            install_diagnostic(out,apk))
    installed=adb("shell","pm","path",FACTORY).splitlines()
    require(len(installed)==1 and
            bool(re.fullmatch(r"package:/data/app/(?:[^/\s]+/)*base\.apk",installed[0].strip())),
            "Factory install reported Success but pm path did not confirm the expected package")

def show_factory():
    trace=adb("shell","dumpsys","activity","activities")
    component=re.compile(r"com\.gba2apk\.factory/(?:com\.gba2apk\.factory)?\.FactoryActivity(?:[\s}]|$)")
    return any(component.search(ln) for ln in trace.splitlines() if
               "topResumedActivity" in ln or "mResumedActivity" in ln)

def nodes():
    adb("shell","uiautomator","dump",UI_XML,seconds=15)
    xml=adb("exec-out","cat",UI_XML)
    require(len(xml)<1024*1024 and "<!DOCTYPE" not in xml,"unexpected accessibility XML")
    tree=ET.fromstring(xml)
    require(tree.tag=="hierarchy","unexpected accessibility root")
    return tree

def match(tree,pkgs,name,role=None,field="text"):
    expected={normalized(n) for n in ([name] if isinstance(name,str) else name)}
    return [n for n in tree.iter("node") if n.get("package") in pkgs and
            normalized(n.get(field,"")) in expected and (role is None or n.get("class")==role)]

def single(items,why):
    require(len(items)==1,f"{why}: expected one accessible node, got {len(items)}")
    return items[0]

def box(n):
    found=re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]",n.get("bounds",""))
    require(found,"missing accessibility bounds")
    x,y,x2,y2=map(int,found.groups())
    require(0<=x<x2<=10000 and 0<=y<y2<=10000,"node is outside visible bounds")
    return x,y,x2,y2

def enabled(n):
    return n.get("enabled")=="true"

def action(tree,n,pkgs):
    parent={item:p for p in tree.iter() for item in p}
    while n is not None and n.get("package") in pkgs:
        if n.get("clickable")=="true" and enabled(n):
            x,y,x2,y2=box(n)
            adb("shell","input","tap",(x+x2)//2,(y+y2)//2)
            return
        n=parent.get(n)
    raise Refusal("the exact requested element has no clickable same-package ancestor")

def scroll_factory(tree,down):
    candidates=[n for n in tree.iter("node") if n.get("package")==FACTORY and
                n.get("class")=="android.widget.ScrollView" and n.get("scrollable")=="true"]
    if not candidates: return False
    x,y,x2,y2=box(single(candidates,"Factory page scroll")); h=y2-y
    bottom,upper=y+3*h//4,y+h//3
    adb("shell","input","swipe",(x+x2)//2,bottom if down else upper,
        (x+x2)//2,upper if down else bottom,300)
    return True

def app_control(name,role=None,maxscroll=4,down=True):
    require(show_factory(),"Factory must be the resumed activity")
    for k in range(maxscroll+1):
        tree=nodes(); found=match(tree,{FACTORY},name,role)
        if found: return tree,single(found,name)
        if k==maxscroll or not scroll_factory(tree,down): break
    raise Refusal(f"not found after bounded Factory scrolling: {name}")

def pkg_name(aapt,apk):
    output=run(aapt,"dump","badging",apk,seconds=20)
    hits=re.findall(r"^package: name='([^']+)'",output,re.M)
    return single(hits,"APK manifest package")

def verify_inputs(work,toolroot,scratch):
    rom=scratch/"known-synthetic.gba"
    run("node",ROOT/"java/tests/fixture.js",rom)
    expected=rom.read_bytes()
    apk=work/"factory.apk"
    require(apk.is_file(),"Factory APK not found")
    with zipfile.ZipFile(apk) as z:
        demos=[i for i in z.infolist() if i.filename=="assets/demo.gba"]
        demo=single(demos,"embedded demo")
        require(demo.file_size==len(expected) and z.read(demo)==expected,
                "Factory embedded input is not the known repository synthetic demo")
    digest=hashlib.sha256(expected).hexdigest()[:16]
    require((work/"fixture-id").read_text().strip()==digest,"synthetic fixture identity changed")
    require(pkg_name(toolroot/"aapt2",apk)==FACTORY,"not the expected Factory package")
    run(toolroot/"apksigner","verify",apk,seconds=20)
    return digest,rom

def check_emulator(package):
    names=[s.strip() for s in adb("emu","avd","name").splitlines() if s.strip() and s.strip()!="OK"]
    require(names==[AVD],"refusing any device other than the named CI AVD")
    require(adb("shell","getprop","sys.boot_completed").strip()=="1","AVD is not booted")
    for p in (FACTORY,package):
        observed=adb("shell","pm","list","packages",p).splitlines()
        require("package:"+p not in [v.strip() for v in observed],"require fresh AVD: "+p)
    adb("shell","test","!","-e",DOWNLOAD)

def wait_signed(package,pid,budget=180):
    until=time.monotonic()+budget
    expected=normalized(f"APK firmado: {package} Pulsa Guardar APK para exportarlo.")
    while time.monotonic()<until:
        require(show_factory(),"Factory left foreground during conversion")
        require(adb("shell","pidof","-s",FACTORY).strip()==pid,"Factory restarted")
        tree=nodes()
        text=[normalized(n.get("text","")) for n in tree.iter("node") if n.get("package")==FACTORY]
        error=next((s for s in text if s.startswith("no se generó un apk:")),None)
        require(error is None,f"Factory conversion failed: {error}")
        for s in text:
            if s.startswith("apk firmado:"):
                require(s==expected,"signed package was not the known synthetic child")
                return
        time.sleep(1)
    raise Refusal("timed out waiting for signed synthetic child status")

def picker_shape(tree):
    """Bounded hierarchy metadata only; do not log text, descriptions or paths."""
    token=re.compile(r"^[A-Za-z0-9_.:-]{1,110}$")
    resource=re.compile(r"^(?:android|com\.android\.documentsui|com\.google\.android\.documentsui):id/[A-Za-z0-9_]{1,64}$")
    packages=set()
    safe_nodes=set()
    for n in tree.iter("node"):
        package=n.get("package","")
        if token.fullmatch(package): packages.add(package)
        if package not in DOCS: continue
        rid=n.get("resource-id","")
        role=n.get("class","")
        if n.get("clickable")=="true" or "toolbar" in rid or role=="android.widget.EditText":
            safe_nodes.add((rid if resource.fullmatch(rid) else "?",
                            role if token.fullmatch(role) else "?",
                            "desc" if n.get("content-desc") else "no-desc"))
    return f"packages={sorted(packages)[:8]}; picker controls={sorted(safe_nodes)[:12]}"

def wait_picker():
    # The save tap transitions to a system Activity. Re-read the hierarchy
    # briefly while Factory is still visible or an allowed picker is loading;
    # an unknown package or ambiguous selector is never tapped.
    until=time.monotonic()+10
    for attempt in range(4):
        tree=nodes()
        top={n.get("package") for n in tree.findall("./node") if n.get("package")}
        roots=match(tree,DOCS,("Show roots","Mostrar raíces"),field="content-desc")
        if len(roots)==1 and top and top<=DOCS: return tree,roots[0]
        if (len(roots)>1 or attempt==3 or time.monotonic()>=until or
                not top or not top<=({FACTORY}|DOCS)):
            raise Refusal(f"picker root drawer: expected one accessible node, got {len(roots)}; "+
                          picker_shape(tree))
        time.sleep(0.4)

def downloads_row(tree):
    # Android 14 DocumentsUI fragment_roots.xml and item_root.xml:
    # a ListView owns the root rows, and the title is android:id/title.
    # Top-bar/path labels and the file list are not rows in this ListView.
    top={n.get("package") for n in tree.findall("./node") if n.get("package")}
    labels=match(tree,DOCS,("Downloads","Descargas"))
    parent={item:p for p in tree.iter() for item in p}
    lists=[n for n in tree.iter("node") if n.get("package") in DOCS and
           n.get("resource-id")==n.get("package")+":id/roots_list" and
           n.get("class")=="android.widget.ListView"]
    found=set()
    usable=bool(top and top<=DOCS and len(lists)==1)
    if usable:
        container=lists[0]
        package=container.get("package")
        invalid=False
        for label in labels:
            if label.get("resource-id")!="android:id/title": continue
            chain=[]
            n=parent.get(label)
            while n is not None and n is not container and n.get("package")==package:
                chain.append(n)
                n=parent.get(n)
            if n is not container: continue
            # Require a clickable ancestor strictly inside the roots list;
            # the list itself and the title node are never the tap target.
            clickable=[n for n in chain if n.get("clickable")=="true" and enabled(n)]
            if len(clickable)!=1:
                invalid=True
                continue
            found.add(clickable[0])
        if len(found)==1 and not invalid:
            return next(iter(found))
    # Bounded safe IDs only; no titles, paths, descriptions or raw XML.
    resource=re.compile(r"^(?:android|com\.android\.documentsui|com\.google\.android\.documentsui):id/[A-Za-z0-9_]{1,64}$")
    ancestry=[]
    for label in labels[:8]:
        ids=[]
        n=label
        for _ in range(8):
            if n is None: break
            rid=n.get("resource-id","")
            ids.append(rid if resource.fullmatch(rid) else "?")
            n=parent.get(n)
        ancestry.append(ids)
    raise Refusal(f"Downloads root: expected one enabled row in a unique roots list; "
                  f"lists={len(lists)} labels={len(labels)} clickable rows={len(found)}; IDs={ancestry}")

def export_dialog():
    tree,roots=wait_picker()
    print("Factory UI checkpoint: exact DocumentsUI navigation control visible",flush=True)
    action(tree,roots,DOCS)
    tree=nodes()
    root=downloads_row(tree)
    action(tree,root,DOCS)
    tree=nodes()
    require(bool(match(tree,DOCS,("Downloads","Descargas"))),"not the Downloads root")
    single(match(tree,DOCS,TITLE,"android.widget.EditText"),"untouched default export filename")
    save=single([n for n in match(tree,DOCS,("Save","Guardar"),"android.widget.Button")
                 if n.get("resource-id")=="android:id/button1"],"Save document button")
    action(tree,save,DOCS)

def wait_export(pid,budget=35):
    until=time.monotonic()+budget
    while time.monotonic()<until:
        tree=nodes()
        require(show_factory(),"unexpected window after export (no prompt is auto-approved)")
        require(adb("shell","pidof","-s",FACTORY).strip()==pid,"Factory restarted after export")
        statuses=[n.get("text","") for n in tree.iter("node") if n.get("package")==FACTORY]
        require(not any(normalized(t).startswith("error al guardar:") for t in statuses),"Factory export failed")
        if match(tree,{FACTORY},"APK exportado. Puedes abrirlo desde Archivos para instalarlo."):
            adb("shell","test","-s",DOWNLOAD)
            return
        time.sleep(0.5)
    raise Refusal("timed out waiting for a completed export")

def drive(work,toolroot):
    with tempfile.TemporaryDirectory(prefix="factory-art-ui-",dir=work) as tmp:
        scratch=Path(tmp)
        digest,rom=verify_inputs(work,toolroot,scratch)
        package="com.gba2apk.install.g"+digest
        check_emulator(package)
        adb("shell","input","keyevent","KEYCODE_WAKEUP")
        adb("shell","wm","dismiss-keyguard")
        install_factory(work/"factory.apk")
        print("Factory UI checkpoint: install and package confirmed",flush=True)
        started=adb("shell","am","start","-W","-n",FACTORY_COMPONENT,seconds=30)
        require("Status: ok" in [s.strip() for s in started.splitlines()],"Factory launch failed")
        pid=adb("shell","pidof","-s",FACTORY).strip()
        require(bool(re.fullmatch(r"\d+",pid)),"Factory PID missing")
        app_control(PROFILE,"android.widget.TextView")
        _,n=app_control(MODE_CONTROL,"android.widget.CheckBox")
        require(n.get("checked")=="true" and enabled(n),"detached compile checkbox is not checked")
        tree,n=app_control(ROM_CONTROL,"android.widget.Button")
        action(tree,n,{FACTORY})
        app_control(ROM_SELECTED,"android.widget.TextView",down=False)
        tree,n=app_control(GENERATE,"android.widget.Button")
        action(tree,n,{FACTORY})
        # Keep the status at the bottom of the same known Factory
        # ScrollView; this also makes the eventual export button visible.
        for _ in range(4):
            if not scroll_factory(nodes(),True): break
        wait_signed(package,pid)
        print(f"Factory UI checkpoint: signed expected synthetic package {package}",flush=True)
        tree,n=app_control(EXPORT,"android.widget.Button",down=False)
        action(tree,n,{FACTORY})
        export_dialog()
        wait_export(pid)
        print("Factory UI checkpoint: export status and nonempty candidate confirmed",flush=True)
        child=scratch/"child.apk"
        adb("pull",DOWNLOAD,child,seconds=30)
        require(pkg_name(toolroot/"aapt2",child)==package,"exported package mismatch")
        run(toolroot/"apksigner","verify",child,seconds=20)
        run("python3",ROOT/"factory/ci/check-detached-payload.py",child,rom,"--synthetic",seconds=35)
        rom.unlink()
        (scratch/"fixture-id").write_text(digest+"\n")
        print("PASS actual Factory UI demo exported exactly the synthetic detached child",flush=True)
        # Existing checked emulator smoke installs and tests this actual
        # product, not the host-built child in the parent work directory.
        subprocess.run(["bash",str(ROOT/"factory/ci/android-emulator-smoke.sh"),str(scratch)],
                       check=True,timeout=150)

if __name__=="__main__":
    try:
        require(len(sys.argv)==3,"usage: drive.py SMOKE_WORK BUILD_TOOLS_DIR")
        drive(Path(sys.argv[1]).resolve(strict=True),Path(sys.argv[2]).resolve(strict=True))
    except (Refusal,ValueError,IndexError,OSError,ET.ParseError,zipfile.BadZipFile,
            subprocess.SubprocessError) as error:
        sys.exit(f"Factory UI smoke refused: {error}")
