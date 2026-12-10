#!/usr/bin/env python3
"""Menu/consent smoke on two fresh API35 AVDs using Maker-signed synthetic exports."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import importlib.util
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import xml.etree.ElementTree as ET

LAB=Path(__file__).resolve().parent
sys.path.insert(0,str(LAB.parent))
import smoke

root=LAB.parents[2]
dual=smoke.module("dual_lab",root/"experiments/link-serial-only/sdk-link-dual.py")
lab=dual.lab
LABEL="Co‑op"
TITLE="Co‑op · Link por Wi‑Fi"
ACTIVATE="Activar Link"


def exactly(nodes,app,label,actionable=False):
    selected=[n for n in nodes if n.get("package")==app and
              (n.get("text","").casefold()==label.casefold() or n.get("content-desc","").casefold()==label.casefold()) and
              (not actionable or n.get("clickable")=="true" and n.get("enabled")=="true")]
    return selected[0] if len(selected)==1 else None


def consent(nodes,app,offer):
    if dual.ui_owner(nodes,app)!="player":return None
    title,action=(LABEL,ACTIVATE) if offer else (TITLE,"Crear invitación")
    other=(TITLE,"Crear invitación","Pegar invitación") if offer else (ACTIVATE,"Desconectar")
    if exactly(nodes,app,title) is None or any(exactly(nodes,app,x) is not None for x in other):return None
    if exactly(nodes,app,"Volver" if offer else "Pegar invitación",True) is None:return None
    return exactly(nodes,app,action,True)


def foreground(device,app,match):
    nodes=device.dump()
    if dual.active_focus(device,app) not in ("game","app-window") or dual.ui_owner(nodes,app)!="player":
        return None
    return match(nodes)


def wait_ui(device,app,label,match):
    return lab.wait(label,lambda:foreground(device,app,match),30)


def toolbar(device,app):
    node=wait_ui(device,app,"exact owned game toolbar did not appear",
                 lambda nodes:exactly(nodes,app,"Menú del juego",True))
    device.tap(*lab.center(node))


def menus(device,app,enabled):
    toolbar(device,app)
    def check(nodes):
        close=exactly(nodes,app,"Cerrar menú del juego",True)
        link=dual.lab.find_node(nodes,app,"Link","Cable Link",actionable=True)
        coop=exactly(nodes,app,LABEL,True)
        if close is None or link is None:return None
        if enabled:return coop
        if coop is not None:raise lab.Fail("plain 16 MiB patch unexpectedly exposes Co-op")
        return close
    got=wait_ui(device,app,"expected compact game menu",check)
    device.tap(*lab.center(got))
    if not enabled:
        wait_ui(device,app,"plain game did not return to toolbar",
                lambda nodes:exactly(nodes,app,"Menú del juego",True))
        return
    abort=wait_ui(device,app,"expected explicit first-use Co-op consent",
                  lambda nodes:exactly(nodes,app,"Volver",True) if consent(nodes,app,True) is not None else None)
    device.tap(*lab.center(abort))
    toolbar(device,app)
    reopen=wait_ui(device,app,"Co-op action missing after consent cancelled",
                   lambda nodes:exactly(nodes,app,LABEL,True))
    device.tap(*lab.center(reopen))
    allow=wait_ui(device,app,"Co-op consent did not stay off after cancellation",
                  lambda nodes:consent(nodes,app,True))
    device.tap(*lab.center(allow))
    wait_ui(device,app,"exact Co-op invitation choices missing after explicit consent",
            lambda nodes:consent(nodes,app,False))
    # Do not create or paste an invitation in this UI-only control.


def package(sdk,apk):
    signer=sdk/"build-tools/35.0.0/apksigner"
    meta=sdk/"build-tools/35.0.0/aapt2"
    subprocess.run([str(signer),"verify",str(apk)],stdout=subprocess.DEVNULL,check=True,timeout=30)
    out=subprocess.check_output([str(meta),"dump","badging",str(apk)],text=True,timeout=20)
    apps=re.findall(r"(?m)^package: name='(app\.gbamaker\.game\.g[0-9a-f]{16})' ",out)
    if len(apps)!=1:raise lab.Fail("not an exact Maker synthetic Player package")
    return apps[0]


def install(guest,app,apk,role):
    if guest.run("shell","pm","list","packages",app).strip():raise lab.Fail("Player is already installed")
    guest.run("install","--no-streaming",str(apk),seconds=65)
    activity=app+"/com.gitsnup.mgbaandroid.DirectActivity"
    guest.run("shell","am","start","-n",activity,seconds=20)
    dual.prepare_game_focus(guest,app,role,{})
    def marker():
        raw=guest.run("exec-out","screencap","-p",seconds=8,optional=True)
        if raw is None:return None
        try:
            w,h=lab.png.viewport(raw)
            if w<=h:return None
            # Across screen placements/scales, a large synthetic purple region
            # must be visible. Do not count Android splash or toolbar colors.
            pts=[(x,y) for x in range(w//9,8*w//9,6) for y in range(h//9,8*h//9,6)]
            colors=lab.png.points(lab.png.decode(raw),pts)
            return True if sum(1 for r,g,b in colors.values() if r>230 and g<10 and 195<b<220)>10 else None
        except ValueError:return None
    lab.wait("no externally visible synthetic fixture marker",marker,20)


def run(args):
    target=(args.inputs/"expected.rom").read_bytes()
    assert len(target)==16*1024*1024
    profile=(args.inputs/"expected.profile").read_bytes()
    smoke.verify_export(args.plain,target,None)
    smoke.verify_export(args.signed,target,profile)
    neg,pos=(package(args.sdk,p) for p in (args.plain,args.signed))
    assert args.disposable_avd and args.a!=args.b and all(re.fullmatch(r"emulator-\d+",s) for s in (args.a,args.b))
    adb=str(args.sdk/"platform-tools/adb")
    with tempfile.TemporaryDirectory(prefix="coop-players.") as work:
        devices=[lab.Device(adb,s,Path(work)/str(i)) for i,s in enumerate((args.a,args.b))]
        for d in devices:
            d.work.mkdir()
            for prop,value in (("ro.kernel.qemu",b"1"),("ro.build.version.sdk",b"35"),("sys.boot_completed",b"1")):
                assert d.run("shell","getprop",prop).strip()==value
            d.run("shell","svc","wifi","disable")
            d.run("shell","svc","data","disable")
        install(devices[0],neg,args.plain,0)
        menus(devices[0],neg,False)
        devices[0].run("uninstall",neg,seconds=18)
        lab.step("PASS ordinary 16 MiB profile-free Player boots, ordinary Link exists, no Co-op")
        with ThreadPoolExecutor(max_workers=2) as pool:
            work=[pool.submit(install,d,pos,args.signed,i) for i,d in enumerate(devices)]
            for f in work:f.result()
            work=[pool.submit(menus,d,pos,True) for d in devices]
            for f in work:f.result()
        lab.step("PASS two Android 35 signed-profile Players booted and required separate local Co-op consent")
        lab.step("NOT TESTED network invitation, pairing, in-game identity consent, or retail game")


def self_test():
    app="app.gbamaker.game.g1234567890abcdef"
    def n(label,action=False,owner=app):
        return ET.Element("node",{"package":owner,"text":label,"clickable":str(action).lower(),"enabled":"true"})
    offer=[n(LABEL),n(ACTIVATE,True),n("Volver",True)]
    assert consent(offer,app,True) is offer[1]
    assert consent(offer[:-1],app,True) is None
    assert consent(offer+[n(TITLE)],app,True) is None
    assert consent(offer+[n("Foreign",True,"foreign.package")],app,True) is None
    active=[n(TITLE),n("CREAR INVITACIÓN",True),n("Pegar invitación",True)]
    assert consent(active,app,False) is active[1]
    assert consent(active+[n(ACTIVATE,True)],app,False) is None
    print("PASS exact negative and positive consent selectors")


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--disposable-avd",action="store_true")
    p.add_argument("--self-test",action="store_true")
    for name in ("inputs","sdk","plain","signed"):p.add_argument("--"+name,type=Path)
    for name in ("a","b"):p.add_argument("--"+name)
    arg=p.parse_args()
    if arg.self_test:self_test()
    elif all((arg.a,arg.b,arg.inputs,arg.sdk,arg.plain,arg.signed)):run(arg)
    else:p.error("use --self-test or supply both lab AVDs and signed/ordinary Maker exports")
