#!/usr/bin/env python3
"""Verify an exact released Maker version -> installed game APK -> local Link, on a fresh rooted AVD."""
import argparse
import hashlib
import importlib.util
import ipaddress
import re
import subprocess
import tempfile
import time
import zipfile
from pathlib import Path


ROOT=Path(__file__).resolve().parent
MAKER="app.gbamaker.maker"
GAME=r"app\.gbamaker\.game\.g[0-9a-f]{16}"


def load(name,file):
    spec=importlib.util.spec_from_file_location(name,file)
    m=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


resume=load("resume",ROOT/"smoke-player-resume-kvm.py")
cover=resume.lab.cover
plab=ROOT.parent/"experiments/link-serial-only"
dual=load("dual",plab/"sdk-link-dual.py")


def wait(label,f,seconds=25):
    end=time.monotonic()+seconds
    while time.monotonic()<end:
        x=f()
        if x is not None and x is not False:return x
        time.sleep(.3)
    raise AssertionError(label)


def listener_ports(table,uid):
    rows=table.splitlines()
    if not rows or not {"local_address","st","uid"} <= set(rows[0].split()):
        raise AssertionError("kernel TCP table unreadable or unexpected")
    ports=set()
    for row in rows[1:]:
        words=row.split()
        if len(words)<10 or not words[7].isdigit() or not re.fullmatch(r"[A-Fa-f0-9]+:[A-Fa-f0-9]{4}",words[1]):
            raise AssertionError("malformed kernel TCP row")
        if words[3]=="0A" and int(words[7])==uid:
            ports.add(int(words[1].split(":")[1],16))
    return ports


def pkg(badging,pattern,version=None):
    m=re.search(r"^package: name='([^']+)' versionCode='[0-9]+' versionName='([^']*)'",badging,re.M)
    if m is None or not re.fullmatch(pattern,m[1]) or (version is not None and m[2]!=version):
        raise AssertionError("APK has unexpected package or version")
    return m[1]


def ui(d,ready,label):
    def probe():
        if d.current_focus() not in ("player-direct","player-owned-other-window"):return None
        nodes=d.dump()
        return ready(nodes) if dual.ui_owner(nodes,d.player)=="player" else None
    return wait(label,probe)


def manual_only_idle(nodes,player):
    return dual.exact_idle_link(nodes,player) and not any(
        n.get("package")==player and n.get("text") in ("Buscar personas","Mostrarme disponible")
        for n in nodes
    )


def run(args):
    assert args.disposable_avd and re.fullmatch(r"emulator-[0-9]+",args.serial)
    assert re.fullmatch(r"[0-9a-f]{64}",args.sha256)
    assert re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+",args.version)
    assert hashlib.sha256(args.maker.read_bytes()).hexdigest()==args.sha256
    def signed(apk,pattern,version=None):
        subprocess.run([args.apksigner,"verify",str(apk)],check=True)
        return pkg(subprocess.check_output([args.aapt2,"dump","badging",str(apk)],text=True),pattern,version)
    maker=signed(args.maker,re.escape(args.maker_package),args.version)
    d=resume.Device(args.adb,args.serial)
    assert d.run("shell","getprop","ro.kernel.qemu")=="1"
    assert d.run("shell","getprop","sys.boot_completed")=="1"
    assert d.run("shell","getprop","ro.build.version.sdk")=="28"
    d.run("root",timeout=15)
    d.run("wait-for-device",timeout=20)
    assert d.run("shell","id","-u")=="0"
    assert f"package:{maker}" not in d.run("shell","pm","list","packages",maker).splitlines()
    assert not re.search(r"^package:"+GAME+r"$",d.run("shell","pm","list","packages","app.gbamaker.game"),re.M)
    d.run("shell","svc","wifi","disable")
    d.run("shell","svc","data","disable")
    d.run("shell","wm","size","400x720")
    d.run("shell","wm","density","160")
    d.run("shell","mkdir","-p","/sdcard/Download")
    d.wake()
    maker_ui=cover.Device(args.adb,args.serial)
    maker_ui.screen=(400,720)
    with tempfile.TemporaryDirectory(prefix="maker-link-026-release-") as tmp:
        temp=Path(tmp)
        rom=temp/"LinkReleaseSoloFixture.gba"
        remote="/sdcard/Download/"+rom.name
        rom.write_bytes(resume.fixture_rom())
        out=temp/"installed-link-release-player.apk"
        try:
            d.run("push",str(rom),remote)
            d.run("install","--no-streaming",str(args.maker),timeout=120)
            maker_ui.open_maker()
            cover.import_fixture(maker_ui,rom.name)
            maker_ui.tap("Crear APK")
            maker_ui.exported(out)
            player=signed(out,GAME,args.version)
            with zipfile.ZipFile(out) as archive:
                names=[n for n in archive.namelist() if n.endswith(".gba")]
                assert len(names)==1 and archive.read(names[0])==rom.read_bytes()
            d.run("install","--no-streaming",str(out),timeout=120)
            d.open(player)
            d.screen=d.viewport()
            d.expect_phase("red")
            uid_matches=re.findall(r"^package:"+re.escape(player)+r" uid:([0-9]+)$",
                                   d.run("shell","pm","list","packages","-U",player),re.M)
            assert len(uid_matches)==1
            uid=int(uid_matches[0])
            def ports():
                return listener_ports(d.run("shell","cat","/proc/net/tcp"),uid)|listener_ports(
                    d.run("shell","cat","/proc/net/tcp6"),uid)
            def no_listener():
                for _ in range(4):
                    assert not ports(),"Player unexpectedly owns a TCP listener"
                    time.sleep(.35)
            def open_link():
                d.click(d.wait_toolbar())
                d.click(ui(d,lambda nodes:dual.lab.find_node(nodes,player,"Link","Cable Link",actionable=True),
                           "Player Link action unavailable"))
            def consent(label):
                return ui(d,lambda nodes:dual.lab.consent_button(nodes,player,label),"Player consent dialog missing")
            def idle():
                return ui(d,dual_idle,"Player idle Link dialog missing")
            def dual_idle(nodes):
                return manual_only_idle(nodes,player)
            def back_idle():
                idle()
                d.run("shell","input","keyevent","4")
                d.wait_toolbar()
            no_listener()
            print("PASS exact released Maker generated signed game; synthetic Player boots offline in solo",flush=True)
            open_link();d.click(consent("Volver"));d.wait_toolbar();no_listener()
            open_link();d.click(consent("Activar para este juego"));idle();no_listener();back_idle()
            d.expect_phase("red")
            d.run("shell","svc","wifi","enable")
            def wlan():
                table=d.run("shell","ip","-4","-o","addr","show","dev","wlan0",timeout=5)
                rows=set(re.findall(r"\binet ([0-9]+(?:\.[0-9]+){3})/\d+\b",table))
                if len(rows)!=1:return None
                addr=ipaddress.IPv4Address(rows.pop())
                return str(addr) if not (addr.is_loopback or addr.is_link_local or addr.is_unspecified or addr.is_multicast) else None
            ip=wait("Wi-Fi lacked a usable unique IPv4",wlan,45)
            open_link();idle();no_listener()
            def owned(nodes,label):
                return dual.lab.find_node(nodes,player,label,actionable=True)
            d.click(ui(d,lambda ns:owned(ns,"Crear invitación"),"Create invitation missing"))
            def invitation():
                def code(nodes):
                    if dual.lab.find_node(nodes,player,"Tu invitación de un solo uso") is None or \
                       owned(nodes,"Copiar") is None or owned(nodes,"Cancelar") is None:return None
                    token=dual.invite_from(nodes,player,ip)
                    return int(token.split(":")[2]) if token is not None else None
                if d.current_focus() not in ("player-direct","player-owned-other-window"):return None
                nodes=d.dump()
                if dual.ui_owner(nodes,player)!="player":return None
                item=owned(nodes,ip)
                if dual.lab.find_node(nodes,player,"Elige la IP de tu red local") is not None and item is not None:
                    d.click(item)
                    return None
                return code(nodes)
            port=wait("No valid invitation on the actual Wi-Fi interface",invitation)
            assert ports()=={port},"Invitation did not match Player-owned listener"
            d.click(ui(d,lambda ns:owned(ns,"Cancelar") if dual.lab.find_node(ns,player,"Tu invitación de un solo uso") is not None
                       and owned(ns,"Copiar") is not None else None,
                       "Exact invitation Cancel action missing"))
            wait("Invitation listener remained open",lambda:not ports())
            no_listener()
            d.wait_toolbar()
            d.expect_phase("red")
            d.run("shell","input","keyevent","KEYCODE_X")
            d.expect_phase("blue")
            print("PASS consent initially off; dismiss or enable without listener (offline + Wi-Fi); explicit listener opened and cancelled; solo still responds",flush=True)
        finally:
            d.run("shell","rm","-f",remote,timeout=10)


def self_test():
    head="sl local_address rem_address st tx_queue rx_queue tr tm->when retrnsmt uid timeout inode"
    def row(port,state,uid):
        return f" 0: 00000000:{port:04x} 00000000:0000 {state} 00000000:00000000 00:00000000 00000000 {uid} 0 123"
    assert listener_ports("\n".join((head,row(8080,"0A",123),row(8081,"01",123),row(8090,"0A",999))),123)=={8080}
    assert listener_ports(head,123)==set()
    for bad in ("", "Permission denied",head+"\nraw bad row"):
        try:listener_ports(bad,123)
        except AssertionError:pass
        else:raise AssertionError("Bad table counted as no listener")
    assert pkg("package: name='app.gbamaker.game.gaabbccddeeff0011' versionCode='26' versionName='0.1.26'",GAME,"0.1.26")
    latest="package: name='app.gbamaker.game.gaabbccddeeff0011' versionCode='27' versionName='0.1.27'"
    assert pkg(latest,GAME,"0.1.27")
    try:pkg(latest,GAME,"0.1.26")
    except AssertionError:pass
    else:raise AssertionError("wrong version accepted")
    player="app.gbamaker.game.gaabbccddeeff0011"
    def node(label, button=False):
        return {"package":player,"text":label,"enabled":"true","clickable":str(button).lower()}
    menu=[node("Cable Link por red local")]+[node(label,True) for label in
          ("Crear invitación","Pegar invitación","Desactivar Link")]
    assert manual_only_idle(menu,player)
    for label in ("Buscar personas","Mostrarme disponible"):
        assert not manual_only_idle(menu+[node(label,True)],player)
    print("PASS release/package and real TCP LISTEN-UID table positive and negative controls")


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--maker",type=Path)
    p.add_argument("--maker-package",required=False,default=MAKER)
    p.add_argument("--sha256")
    p.add_argument("--version")
    p.add_argument("--serial")
    p.add_argument("--adb",default="adb")
    p.add_argument("--aapt2",default="aapt2")
    p.add_argument("--apksigner",default="apksigner")
    p.add_argument("--disposable-avd",action="store_true")
    p.add_argument("--self-test",action="store_true")
    args=p.parse_args()
    if args.self_test:self_test()
    else:
        if not all((args.maker,args.sha256,args.version,args.serial,args.disposable_avd)):p.error("Maker, trusted SHA, exact version, and disposable serial required")
        run(args)
