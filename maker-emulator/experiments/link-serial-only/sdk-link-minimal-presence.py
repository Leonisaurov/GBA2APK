#!/usr/bin/env python3
"""Drive real production NSD/request dialogs in a ROM-free plain test Activity."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import runpy
import sys
import tempfile
import time


dual=runpy.run_path(str(Path(__file__).with_name("sdk-link-dual.py")))
lab=dual["lab"]
presence=lab.presence
APP="app.gbamaker.linklabpresence"
COMPONENT=APP+"/com.gitsnup.mgbaandroid.LinkPresenceProbeActivity"
HOME="Laboratorio de presencia Wi-Fi"


def owner_button(nodes,owners,title,label,list_item=False):
    if owners!="player" or presence.unique(nodes,APP,title) is None:return None
    return (presence.list_item(nodes,APP,label) if list_item else presence.unique(nodes,APP,label,True))


class Peer:
    def __init__(self,device,role):
        self.d=device
        self.role=role

    def get(self,prompt,label=None,*,items=False):
        nodes=self.d.dump()
        owner=dual["ui_owner"](nodes,APP)
        if owner!="player" or dual["active_focus"](self.d,APP) not in ("game","app-window"):return None
        if label is None:return presence.unique(nodes,APP,prompt)
        return owner_button(nodes,owner,prompt,label,items)

    def see(self,prompt,label=None,seconds=18):
        return lab.wait(f"presence probe role {self.role}: expected own dialog {prompt}",
                        lambda:self.get(prompt,label),seconds)

    def tap(self,prompt,label,seconds=18,items=False):
        node=lab.wait(f"presence probe role {self.role}: actionable selector unavailable "+
                      ("peer row" if items else label),lambda:self.get(prompt,label,items=items),seconds)
        self.d.tap(*lab.center(node))

    def alias(self):
        nodes=self.d.dump()
        if (dual["ui_owner"](nodes,APP)!="player" or presence.unique(nodes,APP,presence.VISIBLE) is None or
                dual["active_focus"](self.d,APP) not in ("game","app-window")):return None
        aliases={n.get("text") for n in nodes if n.get("package")==APP and presence.ALIASES.fullmatch(n.get("text",""))}
        return next(iter(aliases)) if len(aliases)==1 else None

    def announce(self):
        self.tap(HOME,"Mostrarme disponible")
        self.tap(presence.ASK,"Disponible")
        opened=time.monotonic()
        return lab.wait("probe host advertisement dialog unavailable",self.alias,12),opened

    def original_surface(self,seconds=18):
        self.see(HOME,"Buscar personas",seconds)
        self.no_handoff()

    def no_handoff(self):
        nodes=self.d.dump()
        if any(n.get("package")==APP and n.get("text","").startswith("Handoff explícito") for n in nodes):
            raise lab.Fail("presence unexpectedly activated the manual handoff callback")


def exercise(host,guest):
    # Presence is absent while the advertiser merely has the consent dialog.
    guest.tap(HOME,"Buscar personas")
    guest.see(presence.SEARCH,"Cerrar")
    host.tap(HOME,"Mostrarme disponible")
    host.see(presence.ASK,"Disponible")
    host.tap(presence.ASK,"Cancelar")
    host.original_surface()
    # Probe a short, stable window of the actual discovery list. Then the
    # same open browser must see a real advertisement after explicit consent.
    for _ in range(2):
        if guest.get(presence.SEARCH) is None:
            raise lab.Fail("guest discovery closed before consent control")
        if any(presence.ALIASES.fullmatch(n.get("text","")) for n in guest.d.dump() if n.get("package")==APP):
            raise lab.Fail("probe advertised a synthetic peer before opt-in")
    lab.step("PASS minimal_presence_opt_in: cancel left the active browser without an announced peer")

    def send(alias):
        guest.tap(presence.SEARCH,alias,24,items=True)
        if host.alias()!=alias or host.get(presence.ACCEPT) is not None:
            raise lab.Fail("selection left the advertised peer unexpectedly or sent without confirmation")
        guest.tap(alias,"Enviar solicitud")

    alias,_=host.announce()
    send(alias)
    host.tap(presence.ACCEPT,"Rechazar",10)
    host.original_surface();guest.original_surface()
    lab.step("PASS minimal_presence_reject: real NSD -> explicit request -> reject -> both home")

    alias,_=host.announce()
    guest.tap(HOME,"Buscar personas")
    send(alias)
    host.tap(presence.ACCEPT,"Aceptar",10)
    host.see(presence.ACCEPTED,"Crear invitación")
    guest.see(presence.ACCEPTED,"Pegar invitación")
    host.no_handoff();guest.no_handoff()
    for target in (host,guest):
        target.tap(presence.ACCEPTED,"Cerrar")
        target.original_surface()
    lab.step("PASS minimal_presence_accept: approval offered manual handoff without invoking it")

    alias,start=host.announce()
    time.sleep(max(0,start+23-time.monotonic()))
    guest.tap(HOME,"Buscar personas")
    lab.wait("expiry control did not see the exact pre-expiry alias",
             lambda:guest.get(presence.SEARCH,alias,items=True),23)
    host.original_surface(seconds=45)
    def absent():
        nodes=guest.d.dump()
        return True if (dual["ui_owner"](nodes,APP)=="player" and
                        presence.unique(nodes,APP,presence.SEARCH) is not None and
                        presence.list_item(nodes,APP,alias) is None) else None
    lab.wait("stale peer alias remained, or discovery closed before removal",absent,24)
    guest.tap(presence.SEARCH,"Cerrar");guest.original_surface()
    lab.step("PASS minimal_presence_expiry: actual alias disappeared from open browse after host lease expired")


def run(args):
    if args.host_serial==args.guest_serial or any(not x.startswith("emulator-") for x in
                                                (args.host_serial,args.guest_serial)):
        raise lab.Fail("requires two explicitly chosen disposable emulators")
    apk=args.materials/"presence-probe.apk"
    with tempfile.TemporaryDirectory(dir=args.private,prefix="presence-ui-") as work:
        devices=[]
        for role,serial in enumerate((args.host_serial,args.guest_serial)):
            location=Path(work)/str(role);location.mkdir()
            d=lab.Device(args.adb,serial,location)
            if d.run("shell","getprop","ro.kernel.qemu").strip()!=b"1":
                raise lab.Fail("refusing non-emulator surface")
            devices.append(d)
        with ThreadPoolExecutor(max_workers=2) as pool:
            ips=list(pool.map(lambda item:dual["provision_wifi"](*item),zip(devices,(0,1))))
        if len(set(ips))!=2:
            raise lab.Fail("presence probe needs distinct real WLAN addresses")
        for d in devices:
            d.run("install","--no-streaming",str(apk),seconds=80)
            launch=d.run("shell","am","start","-W","-n",COMPONENT,seconds=30)
            if b"Status: ok" not in launch:raise lab.Fail("test Activity did not start")
        lab.step("PASS minimal_presence_network: two distinct WLAN peers, no relay, ROM, Player or fullscreen")
        host,guest=(Peer(d,i) for i,d in enumerate(devices))
        host.original_surface();guest.original_surface()
        exercise(host,guest)


def self_test():
    from xml.etree.ElementTree import Element
    def n(text,app=APP,enabled="true"):
        return Element("node",{"text":text,"enabled":enabled,"clickable":"true","package":app})
    title=n(presence.ASK)
    allow=n("Disponible")
    assert owner_button([title,allow],"player",presence.ASK,"Disponible") is allow
    for tree,owner in (([allow],"player"),([title,allow],"android"),([title,allow,allow],"player"),
                       ([title,n("Disponible","other.app")],"player"),
                       ([title,n("Disponible",enabled="false")],"player")):
        assert owner_button(tree,owner,presence.ASK,"Disponible") is None
    assert owner_button([n(HOME),n("Jugador abcdef")],"player",HOME,"Jugador abcdef",True) is None
    print("PASS minimal presence modal owner, unrelated/disabled/duplicate control and unscoped alias negatives")


def main():
    if sys.argv[1:]==["--self-test"]:
        self_test()
        return
    parser=argparse.ArgumentParser(description=__doc__)
    for key in ("adb","host-serial","guest-serial"):parser.add_argument("--"+key,required=True)
    for key in ("materials","private"):parser.add_argument("--"+key,required=True,type=Path)
    try:run(parser.parse_args())
    except lab.Fail as exc:
        print("FAIL "+str(exc),file=sys.stderr)
        raise SystemExit(1)


if __name__=="__main__":main()
