#!/usr/bin/env python3
"""Exact signed Maker, synthetic local SAF art, and cold history reconstruction."""
import argparse
import hashlib
import importlib.util
import re
import struct
import subprocess
import tempfile
import time
import uuid
import xml.etree.ElementTree as ET
import zipfile
import zlib
from pathlib import Path

HERE=Path(__file__).resolve().parent

def load_module(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module

cover=load_module("maker_saf",HERE/"smoke-maker-cover-kvm.py")
png=load_module("maker_png",HERE.parent/"experiments"/"link-serial-only"/"sdk-link-png.py")
MAKER=cover.MAKER
ICON=cover.ICON
COLORS_A=((225,21,49),(243,103,21),(164,32,147),(217,65,97))
COLORS_B=((25,52,231),(21,165,228),(25,81,142),(58,216,189))
COLORS=(COLORS_A,COLORS_B)

def fixture_png(colors):
    width=192
    def chunk(name,data):
        return struct.pack(">I",len(data))+name+data+struct.pack(">I",zlib.crc32(name+data))
    top=b"\0"+bytes(colors[0])*96+bytes(colors[1])*96
    bottom=b"\0"+bytes(colors[2])*96+bytes(colors[3])*96
    return (png.PNG+chunk(b"IHDR",struct.pack(">IIBBBBB",width,width,8,2,0,0,0))
            +chunk(b"IDAT",zlib.compress(top*96+bottom*96))+chunk(b"IEND",b""))

def check_art(data,colors):
    decoded=png.decode(data)
    assert decoded[:2]==(192,192),"icon does not have the generated dimensions"
    coords=[(x,y) for y in (21,63,127,168) for x in (21,63,127,168)]
    samples=png.points(decoded,coords)
    for x,y in coords:
        expected=colors[(2 if y>=96 else 0)+(1 if x>=96 else 0)]
        assert samples[x,y]==expected,"generated icon is not the selected authored artwork"

def check_art_archive(path,rom,colors):
    with zipfile.ZipFile(path) as archive:
        assert archive.read("assets/game.gba")==rom,"different cartridge in generated APK"
        check_art(archive.read(ICON),colors)
        assert cover.CREDITS not in archive.namelist(),"private local provenance leaked into APK"

def run_tool(command):
    return subprocess.check_output(command,text=True,timeout=35)

def app_identity(aapt2,path):
    raw=run_tool([aapt2,"dump","badging",str(path)])
    packages=re.findall(r"(?m)^package: name='([a-zA-Z0-9._]+)' versionCode='([0-9]+)' versionName='([0-9.]+)'",raw)
    assert len(packages)==1,"missing or ambiguous APK package/version"
    package,version_code,version=packages[0]
    label=re.findall(r"(?m)^application-label:'([^'\r\n]{1,100})'$",raw)
    icons=re.findall(r"(?m)^application-icon-([0-9]+):'([^'\r\n]+)'$",raw)
    return package,version_code,version,label,icons

def app_signer(apksigner,path):
    raw=run_tool([apksigner,"verify","--print-certs",str(path)])
    digests=re.findall(r"(?m)^Signer #[0-9]+ certificate SHA-256 digest: ([a-f0-9]{64})$",raw)
    assert len(digests)==1,"expected exactly one verified APK signer"
    return digests[0]

def check_export(args,path,rom,colors):
    package,_,_,labels,icons=app_identity(args.aapt2,path)
    assert package.startswith("app.gbamaker.game.") and len(labels)==1,"wrong exported identity"
    assert any(source==ICON for _,source in icons),"approved launcher icon resource not resolved"
    check_art_archive(path,rom,colors)
    return package,labels[0],app_signer(args.apksigner,path)

def process_ids(raw):
    lines=raw.splitlines()
    if not lines or lines[0].split()!=["PID","NAME"]:return None
    pids=set()
    for line in lines[1:]:
        data=line.split(maxsplit=1)
        if not data:continue
        if len(data)!=2 or not data[0].isdigit():return None
        if data[1]==MAKER:pids.add(int(data[0]))
    return pids

def history_action(tree,title,package,action,*,require_art=False):
    nodes=list(tree.iter("node"))
    parents={child:parent for parent in tree.iter() for child in parent}
    eligible=[n for n in nodes if n.get("package")==MAKER and
              n.get("class")=="android.widget.ImageButton" and n.get("enabled")=="true"
              and n.get("clickable")=="true" and n.get("bounds","[0,0][0,0]")!="[0,0][0,0]"
              and n.get("content-desc")==f"{action}: {title}"]
    if len(eligible)!=1:return None
    candidate=eligible[0]
    ancestor=candidate
    for _ in range(4):
        ancestor=parents.get(ancestor)
        if ancestor is None or ancestor.get("package")!=MAKER:break
        owned=[n for n in ancestor.iter("node") if n.get("package")==MAKER]
        if any(n.get("class")=="android.widget.ScrollView" for n in owned):break
        named=[n for n in owned if n.get("text")==title]
        identified=[n for n in owned if n.get("text")==package]
        remembered=[n for n in owned if n.get("class")=="android.widget.ImageView"
                    and n.get("content-desc")==f"Portada guardada: {title}"
                    and n.get("bounds","[0,0][0,0]")!="[0,0][0,0]"]
        if len(named)==1 and len(identified)==1 and (not require_art or len(remembered)==1):
            return candidate
    return None

class Device(cover.Device):
    def wait_process(self,stopped=False,previous=frozenset()):
        until=time.monotonic()+18
        while time.monotonic()<until:
            try:
                current=process_ids(self.run("shell","ps","-A","-o","PID,NAME",timeout=8))
                if current is not None and ((stopped and not current) or
                    (not stopped and len(current)==1 and not current&previous)):
                    return current
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired):
                pass
            time.sleep(.33)
        raise AssertionError("Maker process did not reach the required clean lifecycle state")

    def history(self,title,package,action,*,require_art=False):
        deadline=time.monotonic()+45
        height=self.screen[1]
        for_attempt=0
        while time.monotonic()<deadline:
            try:
                tree=self.fresh_ui_tree("/data/local/tmp/maker-history-cover.xml")
                node=history_action(tree,title,package,action,require_art=require_art)
                if node is not None and self.current_focus()=="maker":return node
                for_attempt+=1
                if for_attempt%2==0:
                    # History lives in the initial Maker scroll; fall back up
                    # if the export returned with a lower anchor.
                    y0,y1=(height*3//4,height//3) if for_attempt%10<7 else (height//3,height*3//4)
                    x=self.screen[0]//2
                    self.run("shell","input","swipe",str(x),str(y0),str(x),str(y1),"270")
            except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
                pass
            time.sleep(.4)
        raise AssertionError(f"No unique {action} in the expected Maker history row; {self.diagnostic()}")

def choose_photo(dev,name):
    dev.tap("Elegir ícono",scroll=True)
    picture=dev.downloads(fixture_name=name)
    assert dev.current_focus()=="documentsui","photo was not chosen in Android DocumentsUI"
    dev.click(picture)
    dev.see("Personalizar juego")
    dev.see("Ícono: imagen elegida de tus archivos",seconds=35,scroll=True)
    assert dev.current_focus()=="maker","photo editor did not return to Maker"

def build_and_export(dev,path):
    dev.click(dev.finds(lambda n:dev.exact("Crear APK")(n) and
                        n.get("enabled")=="true" and n.get("clickable")=="true",
                        label="Create APK in the real Maker editor",seconds=45,scroll=True))
    dev.exported(path)

def run(args):
    assert args.disposable_avd and re.fullmatch(r"emulator-\d+",args.serial),"only a disposable AVD"
    assert hashlib.sha256(args.apk.read_bytes()).hexdigest()==args.sha256.lower(),"Maker SHA mismatch"
    package,_,version,_,_=app_identity(args.aapt2,args.apk)
    assert package==MAKER and version==args.version,"wrong Maker release asset"
    app_signer(args.apksigner,args.apk)
    dev=Device(args.adb,args.serial)
    for prop,value in (("ro.kernel.qemu","1"),("ro.build.version.sdk","28"),("sys.boot_completed","1")):
        assert dev.run("shell","getprop",prop)==value
    assert f"package:{MAKER}" not in dev.run("shell","pm","list","packages",MAKER).splitlines()
    dev.run("shell","svc","wifi","disable")
    dev.run("shell","svc","data","disable")
    dev.run("shell","input","keyevent","82")
    dev.run("shell","wm","size","400x720")
    dev.run("shell","wm","density","160")
    dev.screen=(400,720)
    dev.run("shell","mkdir","-p","/sdcard/Download")
    with tempfile.TemporaryDirectory(prefix="maker-history-cover-") as tmp:
        temp=Path(tmp)
        nonce=uuid.uuid4().hex[:8]
        names=[f"HistoryFixture-{nonce}.gba",f"A-red-{nonce}.png",f"B-blue-{nonce}.png"]
        rom=cover.fixture()
        for name,data in zip(names,(rom,fixture_png(COLORS_A),fixture_png(COLORS_B))):
            local=temp/name
            local.write_bytes(data)
            dev.run("push",str(local),"/sdcard/Download/"+name)
        dev.run("install","--no-streaming",str(args.apk),timeout=150)
        dev.open_maker()
        cover.import_fixture(dev,names[0])
        choose_photo(dev,names[1])
        first=temp/"first.apk"
        build_and_export(dev,first)
        identity=check_export(args,first,rom,COLORS_A)
        pkg,title,signer=identity
        print("PASS first local SAF image is the actual signed APK launcher icon",flush=True)
        dev.click(dev.history(title,pkg,"Editar"))
        dev.see("Personalizar juego")
        choose_photo(dev,names[2])
        second=temp/"edited.apk"
        build_and_export(dev,second)
        assert check_export(args,second,rom,COLORS_B)==identity,"edit duplicated or replaced game identity"
        print("PASS history Editar → another SAF image → same package/title/signer with replaced icon",flush=True)

        # Source photo removal is restricted to these two authored files on
        # the disposable AVD after observing the updated signed export.
        for name in names[1:]:dev.run("shell","rm","--","/sdcard/Download/"+name)
        previous=dev.wait_process()
        dev.run("shell","am","force-stop",MAKER)
        dev.wait_process(stopped=True)
        dev.open_maker()
        dev.wait_process(previous=previous)
        dev.click(dev.history(title,pkg,"Editar",require_art=True))
        dev.see("Personalizar juego")
        dev.see("Ícono: imagen elegida de tus archivos",scroll=True)
        assert dev.current_focus()=="maker","cold editor is not the expected app"
        dev.tap("Cancelar")
        dev.click(dev.history(title,pkg,"Regenerar APK",require_art=True))
        third=temp/"cold-rebuilt.apk"
        dev.exported(third)
        assert check_export(args,third,rom,COLORS_B)==identity,"cold history did not preserve the edited icon and identity"
        print("PASS new Maker PID, same history identity, regenerated edited icon without either original image",flush=True)

def self_test():
    for colors in COLORS:check_art(fixture_png(colors),colors)
    for data in (fixture_png(COLORS_A),fixture_png((COLORS_B[0],)*4),fixture_png(COLORS_B)[:-1]):
        try:check_art(data,COLORS_B)
        except (ValueError,AssertionError):pass
        else:raise AssertionError("wrong or incomplete art accepted")
    assert process_ids("PID NAME\n10 init\n11 "+MAKER+"\n12 "+MAKER+":helper")=={11}
    assert process_ids("PID NAME\n10 init")==set()
    assert process_ids("invalid")==None
    title="Game"
    package="app.gbamaker.game.g0000000000000000"
    body=(f'<node package="{MAKER}"><node package="{MAKER}" text="{title}"/>'
          f'<node package="{MAKER}" text="{package}"/>'
          f'<node package="{MAKER}" class="android.widget.ImageButton" enabled="true" clickable="true"'
          f' bounds="[10,10][58,58]" content-desc="Editar: {title}"/></node>')
    assert history_action(ET.fromstring("<hierarchy>"+body+"</hierarchy>"),title,package,"Editar") is not None
    assert history_action(ET.fromstring("<hierarchy>"+body+"</hierarchy>"),title,package,"Editar",require_art=True) is None
    art=f'<node package="{MAKER}" class="android.widget.ImageView" bounds="[10,60][52,102]" content-desc="Portada guardada: Game"/>'
    with_art=body[:-7]+art+body[-7:]
    assert history_action(ET.fromstring("<hierarchy>"+with_art+"</hierarchy>"),title,package,"Editar",require_art=True) is not None
    assert history_action(ET.fromstring("<hierarchy>"+body*2+"</hierarchy>"),title,package,"Editar") is None
    assert history_action(ET.fromstring("<hierarchy>"+body+"</hierarchy>"),title,package+".bad","Editar") is None
    print("PASS authored RGB images, wrong/default/truncated controls, same-row identity and fresh PID assertions; no Android ran")

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--apk",type=Path)
    p.add_argument("--sha256")
    p.add_argument("--version")
    p.add_argument("--serial")
    p.add_argument("--disposable-avd",action="store_true")
    p.add_argument("--adb",default="adb")
    p.add_argument("--aapt2",default="aapt2")
    p.add_argument("--apksigner",default="apksigner")
    args=p.parse_args()
    if args.self_test:return self_test()
    if not all((args.apk,args.sha256,args.version,args.serial)):
        p.error("APK, digest, version and serial are required")
    run(args)

if __name__=="__main__":main()
