#!/usr/bin/env python3
"""Manual LaunchBox entrypoint smoke for a disposable Android 28 AVD; no public artifacts."""
import argparse
import hashlib
import importlib.util
import os
import re
import struct
import subprocess
import tempfile
import time
import uuid
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("cover_smoke", HERE/"smoke-maker-cover-kvm.py")
shared=importlib.util.module_from_spec(spec)
spec.loader.exec_module(shared)
MAKER=shared.MAKER
SPAIN_MEDIA="https://images.launchbox-app.com/cfc2454e-b2f0-484b-b537-ecf0b25affab.jpg"
CREDIT="LaunchBox · imagen del editor (derecho de uso confirmado)"


def find_spanish_card(node):
    text=" ".join((node.get("text", ""),node.get("content-desc",""))).casefold()
    return node.get("package")==MAKER and "box - front" in text and "spain" in text


def verify_generated(path,rom):
    with zipfile.ZipFile(path) as app:
        assert app.read("assets/game.gba")==rom,"fixture ROM mismatch"
        png=app.read(shared.ICON)
        assert png.startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR")
        assert struct.unpack(">II",png[16:24])==(192,192)
        credit=app.read(shared.CREDITS).decode("utf-8")
        assert credit.startswith(CREDIT+"\n") and SPAIN_MEDIA in credit
        assert "searchText=" not in credit and "?" not in credit
        return hashlib.sha256(png).hexdigest()


def self_test():
    import io
    import xml.etree.ElementTree as ET
    mock=ET.Element("node",{"text":"Box - Front (Spain) - 1474 × 1484","package":MAKER})
    assert find_spanish_card(mock)
    mock.set("package","com.android.chrome")
    assert not find_spanish_card(mock)
    # A semantic role is only allowed in the exact dialog and never overrides
    # a visible wrong label or acts on an inactive/foreign button.
    title=ET.Element("node",{"package":MAKER,"text":"Confirmación de prueba"})
    attrs={"package":MAKER,"class":"android.widget.Button","resource-id":"android:id/button1",
           "enabled":"true","clickable":"true","bounds":"[10,12][20,35]"}
    primary=ET.Element("node",attrs)
    assert dialog_button([title,primary],"Confirmación de prueba","Abrir",1) is primary
    assert dialog_button([primary],"Confirmación de prueba","Abrir",1) is None
    assert dialog_button([title,primary,primary],"Confirmación de prueba","Abrir",1) is None
    primary.set("text","Close")
    assert dialog_button([title,primary],"Confirmación de prueba","Abrir",1) is None
    primary.set("text","ABRIR")
    assert dialog_button([title,primary],"Confirmación de prueba","Abrir",1) is primary
    primary.set("package","com.android.chrome")
    assert dialog_button([title,primary],"Confirmación de prueba","Abrir",1) is None
    fixture=io.BytesIO()
    with zipfile.ZipFile(fixture,"w") as z:
        z.writestr("assets/game.gba",shared.fixture())
        z.writestr(shared.ICON,b"\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR"+struct.pack(">II",192,192))
        z.writestr(shared.CREDITS,CREDIT+"\n"+SPAIN_MEDIA)
    assert len(verify_generated(fixture,shared.fixture()))==64
    try:verify_generated(fixture,b"another ROM")
    except AssertionError:pass
    else:raise AssertionError("Accepted incorrect fixture")
    print("PASS lab predicates and synthetic export verification; Android not run")


def check_options_disclosure(dev):
    dev.see("Editar paquete de Android",scroll=True)
    assert not any(dev.exact("Paquete de Android")(node) for node in dev.dump()),"advanced package is not collapsed"
    dev.tap("Editar paquete de Android")
    dev.see("Paquete de Android",scroll=True)
    dev.see("Usar paquete recomendado",scroll=True)
    dev.tap("Ocultar paquete de Android",scroll=True)
    dev.see("Editar paquete de Android")
    assert not any(dev.exact("Paquete de Android")(node) for node in dev.dump()),"advanced package did not close"
    print("PASS default package stays out of the creation flow and can be expanded",flush=True)


def dialog_button(nodes,title,label,role):
    if not any(shared.Device.exact(title)(n) for n in nodes):
        return None
    candidates=[]
    for node in nodes:
        matching_label=shared.Device.exact(label)(node)
        matching_role=(role in (1,2,3) and node.get("resource-id")==f"android:id/button{role}"
                       and not node.get("text","").strip())
        if (node.get("package")==MAKER and node.get("class")=="android.widget.Button"
                and node.get("clickable")=="true" and node.get("enabled")=="true"
                and node.get("bounds","[0,0][0,0]")!="[0,0][0,0]" and (matching_label or matching_role)):
            candidates.append(node)
    return candidates[0] if len(candidates)==1 else None


def tap_dialog_button(dev,title,label,role):
    deadline=time.monotonic()+35
    while time.monotonic()<deadline:
        try:
            node=dialog_button(dev.dump(),title,label,role)
            if node is not None and dev.current_focus()=="maker":
                dev.click(node)
                return
        except (subprocess.CalledProcessError,subprocess.TimeoutExpired,ET.ParseError):
            pass
        time.sleep(.2)
    raise AssertionError(f"Visible Maker dialog did not expose actionable {label}; {dev.diagnostic()}")


def gallery(dev):
    dev.tap("Buscar portada",scroll=True)
    dev.see("Portadas")
    def loaded_poster(n):
        desc=n.get("content-desc","")
        return (n.get("package")==MAKER and n.get("clickable")=="true" and
                n.get("enabled")=="true" and desc.startswith("Carátula de prueba, Libretro"))
    dev.click(dev.finds(loaded_poster,label="clickable loaded Libretro thumbnail"))
    dev.see("Carátula de prueba")
    dev.see("Al usarla confirmas que tienes permiso.")
    dev.tap("Detalles")
    dev.see("Ocultar detalles")
    dev.tap("Ocultar detalles")
    dev.see("Detalles")
    tap_dialog_button(dev,"Carátula de prueba","Descartar",2)
    dev.see("Portadas")
    dev.finds(loaded_poster,label="same loaded thumbnail after cancellation")
    print("PASS Buscar portada → direct visual result → preview/details/discard → same gallery",flush=True)
    dev.finds(lambda n:dev.exact("Mi imagen")(n) and n.get("class")=="android.widget.Button"
              and n.get("enabled")=="true" and n.get("clickable")=="true",
              label="native Mi imagen action in gallery")
    tap_dialog_button(dev,"Portadas","Filtros",0)
    dev.see("Filtros y fuentes")
    dev.see("Región de Libretro")
    # The user's action is applying the chosen filters, not just dismissing
    # their dialog. Prove the normal search action returns to a visible grid.
    tap_dialog_button(dev,"Filtros y fuentes","Buscar",1)
    dev.see("Portadas")
    dev.finds(loaded_poster,label="selectable gallery thumbnail after applying filters")
    print("PASS gallery actions visible; applying filters returns to selectable gallery",flush=True)


def launchbox(dev,mode,entered_gallery=False):
    if not entered_gallery:
        dev.tap("Buscar portada",scroll=True)
        if mode!="open-only":dev.see("Portadas")
    dev.tap("Explorar LaunchBox en Maker",scroll=True)
    dev.see("LaunchBox dentro de Maker")
    if mode=="fixture":
        dev.finds(lambda n:n.get("package")==MAKER and
                  n.get("content-desc")=="Título para LaunchBox" and bool(n.get("text","").strip()) and
                  n.get("class")=="android.widget.EditText",
                  label="prefilled LaunchBox game title")
    tap_dialog_button(dev,"LaunchBox dentro de Maker","Abrir LaunchBox",1)
    dev.see("Cerrar LaunchBox")
    dev.finds(lambda n:n.get("package")==MAKER and n.get("class")=="android.webkit.WebView",
              label="internal LaunchBox WebView")
    assert dev.current_focus()=="maker","browser handoff detected"
    if mode=="fixture":
        statuses={
            "Pantalla móvil sin desborde": True,
            "CSS móvil no cargado": False,
            "Tamaño móvil inválido": False,
            "Desborde horizontal": False,
        }
        status=dev.finds(lambda n:n.get("package")==MAKER and n.get("text") in statuses,
                         scroll=True,label="one of the WebView fixture's layout outcomes").get("text")
        assert statuses[status],f"LaunchBox fixture: {status}"
        print("PASS LaunchBox 320–400 CSS px, no document overflow; native overview and pinch zoom enabled",flush=True)


def select_spain(dev,mode):
    if mode=="fixture":dev.tap("Portada española de prueba",scroll=True)
    else:dev.click(dev.finds(find_spanish_card,seconds=40,scroll=True,label="official Spanish front cover link"))
    dev.see("¿Usar esta carátula?",seconds=38)
    assert dev.current_focus()=="maker","native confirmation opened externally"


def run(args):
    if not re.fullmatch(r"emulator-[0-9]+",args.serial) or not args.disposable_avd:
        raise RuntimeError("Use only an explicitly selected disposable emulator.")
    sha=hashlib.sha256(args.apk.read_bytes()).hexdigest()
    assert sha==args.sha256.lower(),"APK hash mismatch"
    badging=subprocess.check_output([args.aapt2,"dump","badging",str(args.apk)],text=True)
    assert f"package: name='{MAKER}'" in badging
    if args.version:
        assert f"versionName='{args.version}'" in badging,"APK version mismatch"
    subprocess.run([args.apksigner,"verify",str(args.apk)],check=True)
    dev=shared.Device(args.adb,args.serial)
    assert dev.run("shell","getprop","ro.kernel.qemu")=="1"
    assert dev.run("shell","getprop","sys.boot_completed")=="1"
    assert dev.run("shell","getprop","ro.build.version.sdk")=="28"
    assert f"package:{MAKER}" not in dev.run("shell","pm","list","packages",MAKER).splitlines(), "use a fresh AVD"
    if args.mode=="fixture":
        dev.run("shell","svc","wifi","disable")
        dev.run("shell","svc","data","disable")
        # Fixture HTML has a same-origin base, no remote resources; the production
        # WebViewClient still must intercept its allowed-origin clickable anchor.
    dev.run("shell","mkdir","-p","/sdcard/Download")
    dev.run("shell","input","keyevent","82")
    sizes=re.findall(r"(\d+)x(\d+)",dev.run("shell","wm","size"))
    if sizes:dev.screen=tuple(map(int,sizes[-1]))
    with tempfile.TemporaryDirectory(prefix="maker-launchbox-lab-") as tmp:
        work=Path(tmp)
        local_rom=work/("LaunchBoxFixture_"+uuid.uuid4().hex[:9]+".gba")
        rom=shared.fixture()
        local_rom.write_bytes(rom)
        remote_rom="/sdcard/Download/"+local_rom.name
        try:
            dev.run("push",str(local_rom),remote_rom)
            dev.run("install","--no-streaming",str(args.apk),timeout=120)
            dev.open_maker()
            if args.mode=="fixture":
                dev.see("Elegir ROM .gba")
                assert not any(dev.exact("Guardar APK firmada")(node) for node in dev.dump()),"empty output is visible"
            shared.import_fixture(dev,local_rom.name)
            if args.mode=="fixture":check_options_disclosure(dev)
            if args.mode=="fixture":gallery(dev)
            launchbox(dev,args.mode,entered_gallery=args.mode=="fixture")
            dev.tap("Cerrar LaunchBox")
            assert dev.current_focus()=="maker","return did not stay in Maker"
            print("PASS in-Maker LaunchBox WebView opened and closed; no Chrome handoff",flush=True)
            if args.mode=="open-only":return
            dev.see("Portadas")
            launchbox(dev,args.mode,entered_gallery=True)
            select_spain(dev,args.mode)
            tap_dialog_button(dev,"¿Usar esta carátula?","Descartar",2)
            dev.see("Cerrar LaunchBox")
            select_spain(dev,args.mode)
            tap_dialog_button(dev,"¿Usar esta carátula?","Usar portada",1)
            dev.see("Ícono: carátula elegida de LaunchBox",scroll=True)
            assert dev.current_focus()=="maker"
            print("PASS gesture → native preview → discard → confirm → selected in Maker",flush=True)
            if args.verify_export:
                dev.tap("Crear APK")
                out=work/"generated-smoke.apk"
                dev.exported(out)
                subprocess.run([args.apksigner,"verify",str(out)],check=True)
                verify_generated(out,rom)
                print("PASS signed synthetic APK has the selected 192×192 icon and original LaunchBox media credit",flush=True)
        finally:
            dev.run("shell","rm","-f",remote_rom,timeout=8)


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--self-test",action="store_true")
    parser.add_argument("--mode",choices=("fixture","live-gallery","open-only"))
    parser.add_argument("--serial")
    parser.add_argument("--apk",type=Path)
    parser.add_argument("--sha256")
    parser.add_argument("--version")
    parser.add_argument("--adb",default="adb")
    parser.add_argument("--aapt2",default="aapt2")
    parser.add_argument("--apksigner",default="apksigner")
    parser.add_argument("--disposable-avd",action="store_true")
    parser.add_argument("--verify-export",action="store_true")
    args=parser.parse_args()
    if args.self_test:return self_test()
    if not (args.mode and args.serial and args.apk and args.sha256):
        parser.error("mode, serial, apk and sha256 are required")
    run(args)


if __name__=="__main__":main()
