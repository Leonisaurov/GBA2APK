#!/usr/bin/env python3
"""Drive real production NSD/request dialogs in a ROM-free plain test Activity."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import runpy
import re
import sys
import tempfile
import time


dual=runpy.run_path(str(Path(__file__).with_name("sdk-link-dual.py")))
lab=dual["lab"]
presence=lab.presence
APP="app.gbamaker.linklabpresence"
COMPONENT=APP+"/com.gitsnup.mgbaandroid.LinkPresenceProbeActivity"
HOME="Laboratorio de presencia Wi-Fi"


PHASES=frozenset(
    b"ANNOUNCE_CLICK SEARCH_CLICK WIFI_INACTIVE WIFI_ZERO_CANDIDATES WIFI_MULTIPLE_CANDIDATES WIFI_UNIQUE "
    b"PLATFORM_UNSUPPORTED NSD_UNAVAILABLE WIFI_CHANGED_BEFORE_SHOW SEARCH_PANEL_ENTERED SEARCH_DIALOG_SHOWN "
    b"MULTICAST_LOCK_BEGIN MULTICAST_LOCK_ACQUIRED START_SECURITY START_ARGUMENT START_STATE START_RUNTIME_OTHER "
    b"WIFI_CHANGED_DURING_LEASE PRESENCE_EXPIRED NSD_DISCOVERY_CALL NSD_DISCOVERY_SUBMITTED NSD_DISCOVERY_ACTIVE "
    b"NSD_DISCOVERY_INTERNAL_ERROR NSD_DISCOVERY_ALREADY_ACTIVE NSD_DISCOVERY_MAX_LIMIT NSD_DISCOVERY_OTHER_CODE "
    b"PRESENCE_FAILED SEND_CLICK SEND_WIFI_CHANGED SEND_STALE_LEASE SEND_SERVICE_GONE NSD_RESOLVE_BEGIN "
    b"NSD_RESOLVE_INTERNAL_ERROR NSD_RESOLVE_ALREADY_ACTIVE NSD_RESOLVE_MAX_LIMIT NSD_RESOLVE_OTHER_CODE "
    b"RESOLVE_STALE NSD_RESOLVED RESOLVED_WIFI_CHANGED RESOLVED_NO_NETWORK RESOLVED_WRONG_NETWORK "
    b"RESOLVED_WRONG_NAME RESOLVED_TYPE_CANONICAL RESOLVED_TYPE_DENIED RESOLVED_TYPE_LEGACY RESOLVED_TYPE_NO_TRAILING_DOT RESOLVED_WRONG_TYPE "
    b"RESOLVED_ADDRESS_REFUSED RESOLVED_PORT_REFUSED RESOLVED_ENDPOINT_ADMITTED NSD_RESOLVE_DEADLINE "
    b"NSD_RESOLVE_CALL_FAILED KNOCK_TIMEOUT KNOCK_CONNECT_ERROR KNOCK_EOF KNOCK_IO_OTHER KNOCK_RUNTIME "
    b"HOST_CONSENT_TELEGRAM HOST_CONSENT_NO_LONGER_LIVE HOST_APPROVAL_DIALOG_SHOWN HOST_APPROVE_CLICK "
    b"HOST_REJECT_CLICK HOST_KNOCK_LISTENING HOST_NSD_REGISTERED HOST_TCP_CONNECTED HOST_SOURCE_REFUSED "
    b"HOST_FRAME_READ HOST_FRAME_VERSION_REFUSED HOST_FRAME_WINDOW_REFUSED HOST_FRAME_ADMITTED HOST_PROMPT_BUSY "
    b"GUEST_TCP_CONNECT GUEST_TCP_CONNECTED GUEST_FRAME_SENT GUEST_RESPONSE_NONCE_REFUSED "
    b"GUEST_RESPONSE_NONCE_MATCH".split())


def phase_samples(raw):
    result=[]
    for line in (raw or b"").splitlines():
        m=re.fullmatch(rb"([A-Z_]+)(?: ([0-9]{1,12}))?",line)
        if m and m[1] in PHASES:result.append((m[1].decode("ascii"),int(m[2]) if m[2] else None))
    return result


def transition(raw):
    if raw is None:return "logcat unavailable"
    events=phase_samples(raw)
    start=next((i for i in range(len(events)-1,-1,-1) if events[i][0] in
                ("SEARCH_CLICK","ANNOUNCE_CLICK")),None)
    if start is None:return "SEARCH_CLICK not observed"
    first=events[start][1]
    return " > ".join(name+(f"(+{tick-first}ms)" if first is not None and tick is not None and tick>=first else "")
                      for name,tick in events[start:])


def modal_role(label):
    if label in ("Cerrar","Cancelar","Rechazar"):return "android:id/button2"
    if label in ("Disponible","Enviar solicitud","Aceptar","Crear invitación","Pegar invitación"):
        # The manual paste action in the unverified peer detail is neutral;
        # this probe only observes paste in the approved handoff (positive).
        return "android:id/button1"
    return None


def owner_button(nodes,owners,title,label,list_item=False):
    if owners!="player" or presence.unique(nodes,APP,title) is None:return None
    if list_item:return presence.list_item(nodes,APP,label)
    if title==HOME:return presence.unique(nodes,APP,label,True)
    role=modal_role(label)
    if role is None:return None
    matches=[n for n in nodes if n.get("package")==APP and n.get("resource-id")==role and
             n.get("class")=="android.widget.Button" and n.get("clickable")=="true" and
             n.get("enabled")=="true" and n.get("text","").casefold()==label.casefold()]
    return matches[0] if len(matches)==1 else None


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
        try:
            exercise(host,guest)
        except lab.Fail:
            for peer in (host,guest):
                d=peer.d
                raw=d.run("logcat","-d","-v","raw","-s","MakerPresenceProbe:I",seconds=7,optional=True)
                nodes=d.dump()
                owned=[label for label in (HOME,presence.SEARCH,"Cerrar","No hay una única Wi-Fi válida")
                       if presence.unique(nodes,APP,label) is not None]
                wm=dual["active_focus"](d,APP)
                os_status=dual["diagnose_app_error"](d,APP) if wm=="app-error" else "none"
                lab.step(f"INFO minimal presence role {peer.role}: "+transition(raw)+
                         f"; focus={wm} ui={dual['ui_owner'](nodes,APP)} "+
                         f"home={HOME in owned} search={presence.SEARCH in owned} "+
                         f"close={owner_button(nodes,dual['ui_owner'](nodes,APP),presence.SEARCH,'Cerrar') is not None} "
                         f"negative-role={any(n.get('package')==APP and n.get('resource-id')=='android:id/button2' for n in nodes)} "
                         f"no-unique-wifi={'No hay una única Wi-Fi válida' in owned} os={os_status}")
            raise


def self_test():
    from xml.etree.ElementTree import Element
    def n(text,app=APP,enabled="true",resource="",cls="android.widget.Button"):
        return Element("node",{"text":text,"enabled":enabled,"clickable":"true","package":app,
                               "resource-id":resource,"class":cls})
    title=n(presence.ASK)
    allow=n("Disponible",resource="android:id/button1")
    assert owner_button([title,allow],"player",presence.ASK,"Disponible") is allow
    for tree,owner in (([allow],"player"),([title,allow],"android"),([title,allow,allow],"player"),
                       ([title,n("Disponible","other.app",resource="android:id/button1")],"player"),
                       ([title,n("Disponible",enabled="false",resource="android:id/button1")],"player"),
                       ([title,n("DISPONIBLE",resource="android:id/button2")],"player"),
                       ([title,n("DISPONIBLE",resource="other:id/button1")],"player"),
                       ([title,n("DISPONIBLE",resource="android:id/button1",cls="android.widget.TextView")],"player"),
                       ([title,n("DISPONIBLE AHORA",resource="android:id/button1")],"player")):
        assert owner_button(tree,owner,presence.ASK,"Disponible") is None
    shown=n(presence.SEARCH)
    for text in ("Cerrar","CERRAR"):
        close=n(text,resource="android:id/button2")
        assert owner_button([shown,close],"player",presence.SEARCH,"Cerrar") is close
    assert owner_button([shown,n("CERRAR",resource="android:id/button1")],"player",presence.SEARCH,"Cerrar") is None
    assert owner_button([shown,n("Cerrar aviso",resource="android:id/button2")],"player",presence.SEARCH,"Cerrar") is None
    accented=n("CREAR INVITACIÓN",resource="android:id/button1")
    assert owner_button([n(presence.ACCEPTED),accented],"player",presence.ACCEPTED,"Crear invitación") is accented
    assert owner_button([n(HOME),n("Jugador abcdef")],"player",HOME,"Jugador abcdef",True) is None
    assert transition(None)=="logcat unavailable"
    assert transition(b"Wi-Fi title\nSEARCH_DIALOG_SHOWN")=="SEARCH_CLICK not observed"
    assert transition(b"SEARCH_CLICK\nWIFI_ZERO_CANDIDATES")== "SEARCH_CLICK > WIFI_ZERO_CANDIDATES"
    assert transition(b"SEARCH_CLICK\nNSD_DISCOVERY_ACTIVE\nSEARCH_CLICK\nprivate data\nSTART_SECURITY")==(
                      "SEARCH_CLICK > START_SECURITY")
    assert transition(b"SEARCH_CLICK\nWIFI_UNIQUE\nSEARCH_DIALOG_SHOWN\nNSD_DISCOVERY_ACTIVE")==(
                      "SEARCH_CLICK > WIFI_UNIQUE > SEARCH_DIALOG_SHOWN > NSD_DISCOVERY_ACTIVE")
    assert transition(b"ANNOUNCE_CLICK 1000\nHOST_TCP_CONNECTED 1234\nHOST_FRAME_ADMITTED 1356\n"
                      b"HOST_APPROVAL_DIALOG_SHOWN 1400") == (
                      "ANNOUNCE_CLICK(+0ms) > HOST_TCP_CONNECTED(+234ms) > HOST_FRAME_ADMITTED(+356ms) "
                      "> HOST_APPROVAL_DIALOG_SHOWN(+400ms)")
    assert transition(b"SEARCH_CLICK 1000\nNSD_RESOLVED 1050\nRESOLVED_TYPE_LEGACY 1070\n"
                      b"RESOLVED_WRONG_NETWORK 1234567890123\nGUEST_TCP_CONNECT 1080 sensitive")==(
                      "SEARCH_CLICK(+0ms) > NSD_RESOLVED(+50ms) > RESOLVED_TYPE_LEGACY(+70ms)")
    print("PASS minimal presence owner/selector negatives and safe distinct tap, Wi-Fi, NSD and UI phase causes")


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
