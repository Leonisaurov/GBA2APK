#!/usr/bin/env python3
"""Non-debug Player clipboard, consent and signed update on two disposable AVDs."""
import importlib.util
import os
from pathlib import Path
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

spec=importlib.util.spec_from_file_location("generated",Path(__file__).with_name("sdk-link-classic-generated.py"))
gen=importlib.util.module_from_spec(spec)
spec.loader.exec_module(gen)
lab,dual=gen.lab,gen.dual
RELAY="app.gbamaker.classicclipboardlab"

def relay_open(d):
    d.run("shell","am","start","-W","-n",RELAY+"/.RelayActivity","--es","disposable","true",seconds=18)
    relay_state(d,"CLIPBOARD_RELAY_READY")


def relay_state(d,label):
    lab.wait("Clipboard relay did not attest its fixed stage",
        lambda:lab.find_node(d.dump(),RELAY,label),14)
    print(label,flush=True)


def relay_button(d,label):
    gen.tap(d,RELAY,label,"Clipboard relay control missing")


def relay_close(d):
    relay_button(d,"Volver al Player")


def dialog(d,app,action):
    out=d.run("shell","am","instrument","-w","-e","player",app,"-e","command",action,
              RELAY+"/.DialogAction",seconds=18)
    if not out or b"clipboard_dialog_status=CLIPBOARD_DIALOG_CLICKED" not in out:
        raise lab.Fail("Normal Player protected dialog action unavailable: "+action)
    print("Normal Player clipboard dialog action: "+action,flush=True)


def transfer(h,g):
    # The input came from OS Clipboard through a separate, foreground, QA-only
    # messaging stand-in. Neither Player is debugged or opened via run-as.
    secret=gen.private(h,RELAY,"read","/system/bin/cat","files/copy-out")
    try:
        gen.private(h,RELAY,"unlink","/system/bin/rm","files/copy-out")
        if re.fullmatch(rb"CB1\.[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{32}",secret) is None:
            raise lab.Fail("Clipboard handoff failed validation")
        gen.private(g,RELAY,"mkdir","/system/bin/mkdir","-p","files")
        if gen.private(g,RELAY,"write","/system/bin/tee","files/copy-in",data=secret)!=secret:
            raise lab.Fail("Clipboard relay write failed")
    finally:
        del secret


def fixture_phase(d,phase):
    def check():
        sample=d.color(lab.png.fixture)
        return sample[:2] if sample is not None and sample[2]==phase else None
    value=lab.wait("Normal Player did not render "+phase,check,35)
    print("Observed normal Player "+phase,flush=True)
    return value


def cancel_foreign(h,app):
    gen.role_menu(h,app,True)
    dialog(h,app,"copy")
    relay_open(h)
    relay_button(h,"Poner copia ajena")
    relay_state(h,"CLIPBOARD_FOREIGN_READY")
    relay_close(h)
    dialog(h,app,"cancel")
    relay_open(h)
    relay_button(h,"Verificar copia ajena")
    relay_state(h,"CLIPBOARD_FOREIGN_PRESERVED")
    relay_close(h)


def accept_control(h,app,allow):
    dialog(h,app,"accept" if allow else "reject")
    print("Normal Player host consent: "+("Autorizar" if allow else "Rechazar"),flush=True)


def copied_attempt(h,g,happ,gapp,allow):
    # Put the out-of-band recipient in the foreground first. The host
    # returns before the guest connects and both Player dialogs are real.
    relay_open(g)
    gen.role_menu(h,happ,True)
    dialog(h,happ,"copy")
    relay_open(h)
    relay_button(h,"Leer copia del Player")
    relay_state(h,"CLIPBOARD_OUT_READY")
    transfer(h,g)
    relay_button(g,"Preparar copia para invitado")
    relay_state(g,"CLIPBOARD_IN_READY")
    relay_close(h)
    relay_close(g)
    gen.role_menu(g,gapp,False)
    dialog(g,gapp,"paste")
    dialog(g,gapp,"connect")
    accept_control(h,happ,allow)
    if not allow:
        for d,app in ((h,happ),(g,gapp)):
            dialog(d,app,"done")
        relay_open(h)
        relay_button(h,"Verificar copia retirada")
        relay_state(h,"CLIPBOARD_OWNED_INVITE_REMOVED")
        relay_close(h)
    else:
        for d,app in ((h,happ),(g,gapp)):
            gen.player_menu(d,app)
            # This button exists only for a current authenticated channel;
            # do not tap it before the game completes both cable epochs.
            lab.wait("Accepted normal Bluetooth link did not become connected",
                     lambda:gen.unique(gen.pick(d.dump(),app,"Desconectar")),20)
            gen.tap(d,app,"Volver","Connected Bluetooth menu could not return to game")


def options_saves(d,app):
    gen.tap(d,app,"Menú del juego","Player toolbar unavailable")
    gen.tap(d,app,"Partidas","Player save options unavailable")


def save_row(nodes,app,label):
    """Use CompactPlayerDialog's title line, never require its detail to be absent."""
    row=dual.state_control(nodes,app,label,True)
    panes=[n for n in nodes if n.get("package")==app and n.get("class")=="android.widget.ScrollView" and
           n.get("scrollable")=="true"]
    if len(panes)>1:
        return None,None
    pane=lab.BOUNDS.fullmatch(panes[0].get("bounds","")) if panes else None
    viewport=tuple(map(int,pane.groups())) if pane else None
    if row is not None:
        actual=lab.BOUNDS.fullmatch(row.get("bounds",""))
        if actual is None:
            return None,viewport
        x1,y1,x2,y2=map(int,actual.groups())
        if x2-x1<20 or y2-y1<28:
            return None,viewport
        # The first row has zero top margin in the sticky-header layout.
        # A flush edge is valid if its visible height and center are safe.
        if viewport and not (viewport[0]<=x1<x2<=viewport[2] and
                             viewport[1]<=y1<y2<=viewport[3] and
                             viewport[1]+12 < (y1+y2)//2 < viewport[3]-12):
            return None,viewport
    return row,viewport


def find_save_row(d,app,label,stage,down=True):
    count=0
    def probe():
        nonlocal count
        nodes=d.dump()
        row,rect=save_row(nodes,app,label)
        if row is not None:
            return row
        if (rect is not None and count<4 and lab.find_node(nodes,app,"Cerrar Partidas",actionable=True) is not None):
            x1,y1,x2,y2=rect
            if x2-x1>20 and y2-y1>=60:
                x=(x1+x2)//2
                start,end=(y1+4*y2)//5,(4*y1+y2)//5
                if not down:start,end=end,start
                d.run("shell","input","swipe",str(x),str(start),str(x),str(end),"250")
                count+=1
        return None
    return lab.wait(stage,probe,25)


def upgrade(d,app,component,apk2):
    options_saves(d,app)
    d.tap(*lab.center(find_save_row(d,app,"Guardar rápido","Pre-update quick save control missing")))
    print("Pre-update real quick save selected",flush=True)
    options_saves(d,app)
    d.tap(*lab.center(find_save_row(d,app,"Desactivar reanudación","Pre-update resume setting missing")))
    find_save_row(d,app,"Activar reanudación","Pre-update resume setting did not change")
    print("Pre-update resume preference visibly changed",flush=True)
    gen.tap(d,app,"Cerrar Partidas","Cannot leave saved preferences")
    out=d.run("install","-r","--no-streaming",str(apk2),seconds=70)
    if not out or b"Success" not in out:
        raise lab.Fail("Android rejected the same-signer update")
    print("Android accepted same-signer update without uninstall",flush=True)
    d.run("shell","am","start","-W","-n",component,seconds=24)
    fixture_phase(d,"blue")
    options_saves(d,app)
    find_save_row(d,app,"Activar reanudación","Resume preference was lost across update")
    print("Post-update resume preference verified",flush=True)
    d.tap(*lab.center(find_save_row(d,app,"Cargar rápido","Post-update quick load control missing",down=False)))
    fixture_phase(d,"green")
    print("PASS normal Player: accepted same-signer update; preference persisted and old quick save restored green",flush=True)


def main():
    if os.getenv("RUNNER_ENVIRONMENT")!="github-hosted" or os.getenv("MAKER_BT_CLASSIC_DISPOSABLE")!="1":
        raise lab.Fail("Refusing outside the exact disposable AVD gate")
    adb=sys.argv[1]
    first,second,relay,work=map(Path,sys.argv[2:])
    devices,apps,comps=[],[],[]
    for role,serial in enumerate(("emulator-5558","emulator-5560")):
        home=work/str(role);home.mkdir()
        d=lab.Device(adb,serial,home)
        comp=(first/f"role{role}/component.txt").read_text().strip()
        if re.fullmatch(r"app\.gbamaker\.game\.g[0-9a-f]{16}/com\.gitsnup\.mgbaandroid\.DirectActivity",comp) is None:
            raise lab.Fail("Unexpected game package")
        if comp!=(second/f"role{role}/component.txt").read_text().strip():
            raise lab.Fail("Update package mismatch")
        d.run("install","-t","--no-streaming",str(relay),seconds=60)
        d.run("install","--no-streaming",str(first/f"role{role}/link-role{role}-qa.apk"),seconds=70)
        devices.append(d);apps.append(comp.split("/")[0]);comps.append(comp)
    if apps[0]==apps[1]:raise lab.Fail("Expected distinct generated roles")
    errors=[dual.capture_error_events(d,app) for d,app in zip(devices,apps)]
    with ThreadPoolExecutor(max_workers=2) as pool:
        def boot(d):
            i=devices.index(d)
            d.run("shell","am","start","-W","-n",comps[i],seconds=22)
            dual.prepare_game_focus(d,apps[i],i,errors[i])
            fixture_phase(d,"blue")
            gen.player_menu(d,apps[i]);gen.allow_nearby(d,apps[i])
        dual.wait_both(pool,devices,boot)
        h,g=devices;ha,ga=apps
        cancel_foreign(h,ha)
        copied_attempt(h,g,ha,ga,False)
        dual.wait_both(pool,devices,lambda d:fixture_phase(d,"blue"))
        copied_attempt(h,g,ha,ga,True)
        for before,after in (("blue","amber"),("amber","green")):
            dims=dual.wait_both(pool,devices,lambda d:fixture_phase(d,before))
            dual.wait_both(pool,devices,lambda d:dual.press_a(d,apps[devices.index(d)],dims[devices.index(d)]))
            dual.wait_both(pool,devices,lambda d:fixture_phase(d,after))
        gen.player_menu(h,ha)
        gen.tap(h,ha,"Desconectar","Clipboard-linked Player did not expose disconnect")
        relay_open(h)
        relay_button(h,"Verificar copia retirada")
        relay_state(h,"CLIPBOARD_OWNED_INVITE_REMOVED")
        relay_close(h)
        def update(d):
            i=devices.index(d)
            upgrade(d,apps[i],comps[i],second/f"role{i}/link-role{i}-qa.apk")
        dual.wait_both(pool,devices,update)
        print("PASS normal Player Bluetooth clipboard, both decisions, scoped cleanup and signed upgrade",flush=True)


def selftest():
    import xml.etree.ElementTree as ET
    app="app.gbamaker.game.g1234567890123456"
    xml=f"""<root><node package="{app}" class="android.widget.Button" enabled="true" clickable="true"
        content-desc="Cerrar Partidas" bounds="[240,1][280,42]"/>
        <node package="{app}" class="android.widget.ScrollView" scrollable="true" bounds="[10,50][280,250]">
          <node package="{app}" class="android.widget.Button" enabled="true" clickable="true" bounds="[20,151][270,218]"
            text="Desactivar reanudación&#10;Reanuda el último estado al abrir"/>
        </node></root>"""
    nodes=lambda text:list(ET.fromstring(text).iter("node"))
    row,pane=save_row(nodes(xml),app,"Desactivar reanudación")
    assert row is not None and pane==(10,50,280,250)
    assert gen.unique(gen.pick(nodes(xml),app,"Desactivar reanudación")) is None # old failure
    first=xml.replace("[20,151][270,218]","[10,50][280,110]").replace(
        "Desactivar reanudación&#10;Reanuda el último estado al abrir","Guardar rápido")
    # Header is sticky and rows have a literal zero top margin.
    row,pane=save_row(nodes(first),app,"Guardar rápido")
    assert row is not None and lab.center(row)==("145","80") and pane==(10,50,280,250)
    assert save_row(nodes(first.replace("[10,50][280,110]","[10,50][280,72]")),app,"Guardar rápido")[0] is None
    assert save_row(nodes(xml.replace("[20,151][270,218]","[20,228][270,250]")),app,"Desactivar reanudación")[0] is None
    assert save_row(nodes(xml.replace("Cerrar Partidas","Cerrar otro diálogo")),app,"Desactivar reanudación")[0] is None
    assert save_row(nodes(xml.replace('text="Desactivar','text="Activar')),app,"Desactivar reanudación")[0] is None
    print("PASS same-signer gate: multiline labels, clipped rows, and flush first quick-save row")


if __name__=="__main__":
    if sys.argv[1:]==["--self-test"]:
        selftest();sys.exit(0)
    try:
        main()
    except lab.Fail as failure:
        detail=str(failure)
        trusted={"Normal Player protected dialog action unavailable: "+v for v in ("copy","cancel","paste","connect","accept","reject","done")}
        trusted|={"Normal Player did not render "+v for v in ("blue","amber","green")}
        trusted|={"Clipboard relay did not attest its fixed stage",
                  "Copied and pasted code did not reach the actual host consent dialog",
                  "Android rejected the same-signer update","Resume preference was lost across update",
                  "Pre-update quick save control missing","Pre-update resume setting missing",
                  "Pre-update resume setting did not change","Cannot leave saved preferences",
                  "Post-update quick load control missing"}
        sys.exit("INCONCLUSIVE normal Player: "+(detail if detail in trusted else "see preceding fixed stage"))
    except (subprocess.SubprocessError,OSError,ValueError):
        sys.exit("INCONCLUSIVE normal Player: ADB/host operation failed")
