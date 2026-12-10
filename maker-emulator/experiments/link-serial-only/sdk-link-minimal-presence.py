#!/usr/bin/env python3
"""Drive real production NSD/request dialogs in a ROM-free plain test Activity."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import runpy
import re
import sys
import subprocess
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
    b"NSD_FOUND_CALLBACK FOUND_STALE_LEASE FOUND_NO_NETWORK FOUND_WRONG_NETWORK FOUND_TYPE_CANONICAL "
    b"FOUND_TYPE_LEGACY FOUND_TYPE_NO_TRAILING_DOT FOUND_TYPE_OTHER FOUND_TYPE_REFUSED FOUND_NAME_REFUSED "
    b"FOUND_ROW_ADMITTED FOUND_LEDGER_REFUSED FOUND_LIST_RENDERED "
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


def owner_button(nodes,owners,title,label,list_item=False,app=APP):
    if owners!="player" or presence.unique(nodes,app,title) is None:return None
    if list_item:
        return presence.list_item(nodes,app,label) if title==presence.SEARCH and presence.ALIASES.fullmatch(label) else None
    if title==HOME:return presence.unique(nodes,app,label,True) if label in ("Mostrarme disponible","Buscar personas") else None
    allowed={presence.SEARCH:("Cerrar",),presence.ASK:("Cancelar","Disponible"),
             presence.ACCEPT:("Rechazar","Aceptar"),
             presence.ACCEPTED:("Cerrar","Pegar invitación","Crear invitación")}
    if label not in allowed.get(title,("Enviar solicitud",) if presence.ALIASES.fullmatch(title) else ()):
        return None
    role=modal_role(label)
    if role is None:return None
    return android_button(nodes,label,role,app)


def android_button(nodes,label,role,app=APP):
    matches=[n for n in nodes if n.get("package")==app and n.get("resource-id")==role and
             n.get("class")=="android.widget.Button" and n.get("clickable")=="true" and
             n.get("enabled")=="true" and n.get("text","").casefold()==label.casefold()]
    return matches[0] if len(matches)==1 else None


def initial_focus(device):
    for part in (("windows",),("displays",),()):
        raw=device.run("shell","dumpsys","window",*part,seconds=4,optional=True)
        name=dual["focused_name"](raw)
        if name is None:continue
        if name in (COMPONENT,APP+"/.LinkPresenceProbeActivity"):return "exact-activity"
        kind=dual["focus_kind"](raw,APP)
        return "foreign-window" if kind=="other-window" else kind
    return "unknown"


def initial_view(before,after,owner,nodes):
    if before!="exact-activity" or after!=before or owner!="player":return None
    home=presence.unique(nodes,APP,HOME)
    search=presence.unique(nodes,APP,"Buscar personas",True)
    advertise=presence.unique(nodes,APP,"Mostrarme disponible",True)
    if home is None or search is None or advertise is None:return None
    if (home.get("class")!="android.widget.TextView" or
            any(n.get("class")!="android.widget.Button" for n in (search,advertise))):return None
    try:
        boxes=tuple((n.get("bounds"),lab.center(n)) for n in (home,search,advertise))
    except lab.Fail:
        return None
    return boxes if len({xy for _,xy in boxes})==3 else None


class StableInitialView:
    def __init__(self):
        self.previous=None

    def observe(self,signature):
        # An empty/partial/rotated/foreign sample resets this gate. Two
        # consecutive complete samples must have the same geometry.
        duplicate=signature is not None and signature==self.previous
        self.previous=signature
        return True if duplicate else None


class Peer:
    def __init__(self,device,role,app=APP):
        self.d=device
        self.role=role
        self.app=app
        self.stage="initial"
        self.start_state=("unknown","unknown","empty",0)

    def await_initial(self,seconds=70):
        self.stage="initial-ui"
        stable=StableInitialView()
        def read():
            before=initial_focus(self.d)
            # Do not dismiss, tap, refocus, or otherwise alter foreign windows.
            # Let transient startup/rotation pass; persistent errors fail closed.
            if before!="exact-activity":
                self.start_state=(before,before,"unread",0)
                return stable.observe(None)
            nodes=self.d.dump()
            owner=dual["ui_owner"](nodes,APP)
            after=initial_focus(self.d)
            self.start_state=(before,after,owner,sum(presence.unique(nodes,APP,t) is not None for t in
                                                       (HOME,"Buscar personas","Mostrarme disponible")))
            return stable.observe(initial_view(before,after,owner,nodes))
        lab.wait(f"presence probe role {self.role}: no stable initial Activity under exact focus",read,seconds)
        self.stage="initial-ready"
        self.no_handoff()

    def owned_sample(self):
        if dual["active_focus"](self.d,self.app) not in ("game","app-window"):return []
        nodes=self.d.dump()
        if dual["ui_owner"](nodes,self.app)!="player" or dual["active_focus"](self.d,self.app) not in ("game","app-window"):
            return []
        return nodes

    def get(self,prompt,label=None,*,items=False):
        nodes=self.owned_sample()
        if not nodes:return None
        if label is None:return presence.unique(nodes,self.app,prompt)
        match=owner_button(nodes,"player",prompt,label,items,self.app)
        # Both choices must be visible before handling an approval; a
        # stale or partially redrawn alert cannot authorize a touch.
        if prompt==presence.ACCEPT and label in ("Aceptar","Rechazar"):
            other="Aceptar" if label=="Rechazar" else "Rechazar"
            if owner_button(nodes,"player",prompt,other,app=self.app) is None:return None
        if prompt==presence.ACCEPTED and label in ("Crear invitación","Pegar invitación"):
            other="Crear invitación" if label=="Pegar invitación" else "Pegar invitación"
            if owner_button(nodes,"player",prompt,other,app=self.app) is not None:return None
        return match

    def see(self,prompt,label=None,seconds=18):
        return lab.wait(f"presence probe role {self.role}: expected own dialog {prompt}",
                        lambda:self.get(prompt,label),seconds)

    def tap(self,prompt,label,seconds=18,items=False):
        node=lab.wait(f"presence probe role {self.role}: actionable selector unavailable "+
                      ("peer row" if items else label),lambda:self.get(prompt,label,items=items),seconds)
        if dual["active_focus"](self.d,self.app) not in ("game","app-window"):
            raise lab.Fail(f"presence probe role {self.role}: lost app focus before action; no tap sent")
        self.d.tap(*lab.center(node))

    def alias(self):
        nodes=self.owned_sample()
        if presence.unique(nodes,self.app,presence.VISIBLE) is None:return None
        aliases={n.get("text") for n in nodes if n.get("package")==self.app and presence.ALIASES.fullmatch(n.get("text",""))}
        return next(iter(aliases)) if len(aliases)==1 else None

    def phases(self):
        return phase_samples(self.d.run("logcat","-d","-v","raw","-s","MakerPresenceProbe:I",
                                       seconds=6,optional=True))

    def await_new_phase(self,start,marker):
        def check():
            now=self.phases()
            if now[:len(start)]!=start:return None
            return True if any(name==marker for name,_ in now[len(start):]) else None
        lab.wait(f"presence role {self.role}: fresh {marker} callback not observed",check,18)

    def open_option(self,label):
        self.tap(HOME,label)

    def is_home(self,nodes):
        return presence.unique(nodes,self.app,HOME) is not None

    def announce(self):
        before=self.phases()
        self.open_option("Mostrarme disponible")
        self.tap(presence.ASK,"Disponible")
        opened=time.monotonic()
        alias=lab.wait("probe host advertisement dialog unavailable",self.alias,12)
        self.await_new_phase(before,"HOST_NSD_REGISTERED")
        return alias,opened

    def browse(self):
        before=self.phases()
        self.open_option("Buscar personas")
        self.see(presence.SEARCH,"Cerrar")
        self.await_new_phase(before,"NSD_DISCOVERY_ACTIVE")

    def order_tail(self,trigger):
        snapshot=self.phases()
        start=next((i for i in range(len(snapshot)-1,-1,-1) if snapshot[i][0]==trigger),None)
        return () if start is None else tuple(name for name,_ in snapshot[start:])

    def await_peer(self,alias):
        def observe():
            nodes=self.owned_sample()
            found=owner_button(nodes,"player",presence.SEARCH,alias,True,self.app)
            if found is not None:return "seen"
            if self.is_home(nodes):
                return "browser-ended"
            return None
        try:return lab.wait("independent order did not show peer row",observe,23)
        except lab.Fail:return "row-deadline"

    def order_summary(self,alias,outcome):
        nodes=self.owned_sample()
        view=("peer-row" if owner_button(nodes,"player",presence.SEARCH,alias,True,self.app) is not None else
              "browser" if owner_button(nodes,"player",presence.SEARCH,"Cerrar",app=self.app) is not None else
              "home" if self.is_home(nodes) else "unverified")
        return classify_order(outcome,self.order_tail("SEARCH_CLICK"),view)

    def close_order_surface(self,alias,advertiser):
        nodes=self.owned_sample()
        title=alias if advertiser else presence.SEARCH
        if self.is_home(nodes):
            self.original_surface()
            return
        if advertiser and presence.unique(nodes,self.app,presence.VISIBLE) is None:
            raise lab.Fail("order cleanup refused an unknown advertiser window")
        self.tap(title,"Cerrar") if not advertiser else self.close_advertisement(alias)
        self.original_surface()

    def close_advertisement(self,alias):
        # Alias dialog is not the similarly named peer detail. Require the
        # advertiser-only body and exact native negative button.
        def control():
            nodes=self.owned_sample()
            if presence.unique(nodes,self.app,alias) is None or presence.unique(nodes,self.app,presence.VISIBLE) is None:
                return None
            return android_button(nodes,"Cerrar","android:id/button2",self.app)
        button=lab.wait("advertiser-only dialog close control missing",control,15)
        if dual["active_focus"](self.d,self.app) not in ("game","app-window"):
            raise lab.Fail("lost advertiser focus before close; no tap sent")
        self.d.tap(*lab.center(button))

    def original_surface(self,seconds=18):
        self.see(HOME,"Buscar personas",seconds)
        self.no_handoff()

    def no_handoff(self):
        nodes=self.d.dump()
        if any(n.get("package")==self.app and n.get("text","").startswith("Handoff explícito") for n in nodes):
            raise lab.Fail("presence unexpectedly activated the manual handoff callback")


def classify_order(observation,guest,view):
    if observation=="seen":return "exact-alias-observed"
    if "PRESENCE_EXPIRED" in guest and view=="home":return "search-expired-before-row"
    if observation=="browser-ended":return "search-ended-unclassified"
    if view!="browser":return "browser-not-attested-at-deadline"
    if "FOUND_LIST_RENDERED" in guest:return "list-rendered-without-exact-alias-control"
    if "FOUND_ROW_ADMITTED" in guest:return "admitted-without-list-render"
    if "NSD_FOUND_CALLBACK" in guest:return "found-callback-not-admitted"
    if "NSD_DISCOVERY_ACTIVE" in guest:return "no-found-callback-on-live-search"
    return "nsd-discovery-not-attested"


def order_trial(host,guest,order):
    if order not in ("publisher-first","browser-first"):raise ValueError("order")
    host.original_surface();guest.original_surface()
    if order=="browser-first":guest.browse()
    alias,_=host.announce()
    if order=="publisher-first":guest.browse()
    observation=guest.await_peer(alias)
    summary=guest.order_summary(alias,observation)
    # Only traces emitted by disposable apps are filtered and only aggregate
    # states reach stdout; no aliases, addresses, packets, or raw logs saved.
    lab.step(f"INFO minimal presence order {order}: {summary}; "
             f"guest={','.join(guest.order_tail('SEARCH_CLICK')) or 'none'}; "
             f"host={','.join(host.order_tail('ANNOUNCE_CLICK')) or 'none'}")
    guest.close_order_surface(alias,False)
    host.close_order_surface(alias,True)
    return summary


def exercise(host,guest,audit=lambda _stage:None):
    # Independent negative: don't reuse the old browser's 60s lease for the
    # real request. Opening/dismissing consent itself must not advertise.
    guest.browse()
    host.open_option("Mostrarme disponible")
    host.see(presence.ASK,"Disponible")
    host.tap(presence.ASK,"Cancelar")
    host.original_surface()
    for _ in range(2):
        nodes=guest.owned_sample()
        if owner_button(nodes,"player",presence.SEARCH,"Cerrar",app=guest.app) is None:
            raise lab.Fail("guest discovery closed before consent control")
        if any(presence.ALIASES.fullmatch(n.get("text","")) for n in nodes if n.get("package")==guest.app):
            raise lab.Fail("probe advertised a synthetic peer before opt-in")
    guest.tap(presence.SEARCH,"Cerrar")
    guest.original_surface()
    audit("cancel-to-solo")
    lab.step("PASS minimal_presence_opt_in: cancel left the active browser without an announced peer; both independent sessions closed")

    primary=order_trial(host,guest,"publisher-first")
    alternate=order_trial(host,guest,"browser-first")
    if primary!="exact-alias-observed":
        raise lab.Fail("presence independent order: publisher-first="+primary+"; browser-first="+alternate)
    audit("discovery-only")
    lab.step("PASS minimal_presence_publisher_first: actual alias observed; browser-first control="+alternate)

    def send(alias):
        guest.tap(presence.SEARCH,alias,24,items=True)
        if host.alias()!=alias or host.get(presence.ACCEPT) is not None:
            raise lab.Fail("selection left the advertised peer unexpectedly or sent without confirmation")
        audit("before-explicit-send")
        guest.tap(alias,"Enviar solicitud")

    alias,_=host.announce()
    guest.browse()
    send(alias)
    host.tap(presence.ACCEPT,"Rechazar",16)
    host.original_surface();guest.original_surface()
    audit("reject-to-solo")
    lab.step("PASS minimal_presence_reject: real NSD -> explicit request -> reject -> both home")

    alias,_=host.announce()
    guest.browse()
    send(alias)
    host.tap(presence.ACCEPT,"Aceptar",16)
    host.see(presence.ACCEPTED,"Crear invitación")
    guest.see(presence.ACCEPTED,"Pegar invitación")
    host.no_handoff();guest.no_handoff()
    for target in (host,guest):
        target.tap(presence.ACCEPTED,"Cerrar")
        target.original_surface()
    audit("accept-handoff")
    lab.step("PASS minimal_presence_accept: approval offered manual handoff without invoking it")

    alias,start=host.announce()
    time.sleep(max(0,start+23-time.monotonic()))
    guest.browse()
    lab.wait("expiry control did not see the exact pre-expiry alias",
             lambda:guest.get(presence.SEARCH,alias,items=True),23)
    host.original_surface(seconds=45)
    def absent():
        nodes=guest.owned_sample()
        return True if (owner_button(nodes,"player",presence.SEARCH,"Cerrar",app=guest.app) is not None and
                        presence.list_item(nodes,guest.app,alias) is None) else None
    lab.wait("stale peer alias remained, or discovery closed before removal",absent,24)
    guest.tap(presence.SEARCH,"Cerrar");guest.original_surface()
    audit("expiry-to-solo")
    lab.step("PASS minimal_presence_expiry: actual alias disappeared from open browse after host lease expired")


def run_player(api,devices,apps):
    global lab
    lab=api.lab  # Share the caller's Fail class and real ADB helpers.
    class PlayerPeer(Peer):
        def open_option(self,label):
            api.enter_link(self.d,self.app,self.role)
            def target():
                nodes=self.owned_sample()
                if not presence.idle(nodes,self.app):return None
                return presence.list_item(nodes,self.app,label)
            row=lab.wait(f"Player role {self.role}: exact Link option {label} unavailable",target,23)
            if api.active_focus(self.d,self.app) not in ("game","app-window"):
                raise lab.Fail(f"Player role {self.role}: lost focus before Link option; no tap sent")
            self.d.tap(*lab.center(row))

        def is_home(self,nodes):
            avoid=(presence.TITLE,presence.ASK,presence.ACCEPT,presence.ACCEPTED,presence.SEARCH,presence.VISIBLE,
                   "Pega la invitación","Cerrar menú del juego","Tu invitación de un solo uso")
            if any(presence.unique(nodes,self.app,title) is not None for title in avoid):return False
            return lab.find_node(nodes,self.app,"Menú del juego",actionable=True) is not None

        def original_surface(self,seconds=18):
            lab.wait(f"Player role {self.role}: solo game controls unavailable",
                     lambda:True if self.is_home(self.owned_sample()) else None,seconds)

    peers=[PlayerPeer(d,i,app) for i,(d,app) in enumerate(zip(devices,apps))]
    initials=[api.phase_observation(d) for d in devices]

    def audit(stage):
        fresh=[presence.assert_clean(api,d,initial,stage,role)
               for role,(d,initial) in enumerate(zip(devices,initials))]
        if stage=="cancel-to-solo":
            if not api.canvas_progress(fresh[0],("PRESENCE_CONSENT_OPEN","PRESENCE_CONSENT_CANCEL")):
                raise lab.Fail("Player exact presence Cancel callback not proven")
            if any(x in fresh[0] for x in ("PRESENCE_AVAILABLE_START","PRESENCE_KNOCK_BOUND")):
                raise lab.Fail("Player opened an advertisement while cancelling consent")
        return fresh

    try:
        audit("initial-player")
        exercise(*peers,audit=audit)
        # No invitation handoff is activated by accepting the nearby
        # request. The normal, user-initiated paste editor remains separate.
        for peer in peers:
            peer.open_option("Pegar invitación")
            def editor():
                nodes=peer.owned_sample()
                if presence.unique(nodes,peer.app,"Pega la invitación") is None:return None
                if android_button(nodes,"Unirme","android:id/button1",peer.app) is None:return None
                return android_button(nodes,"Volver","android:id/button2",peer.app)
            back=lab.wait(f"Player role {peer.role}: manual invitation editor missing",editor,24)
            if api.active_focus(peer.d,peer.app) not in ("game","app-window"):
                raise lab.Fail("manual invitation lost Player focus; no tap sent")
            peer.d.tap(*lab.center(back))
            peer.original_surface()
        audit("manual-paste-cancelled")
        lab.step("PASS player_presence_manual: explicit manual invitation editor still opens and cancels without game transport")
        for peer in peers:
            old=api.events(peer.d)
            api.parts(peer.d,peer.app)
            row=lab.wait(f"Player role {peer.role}: solo quick-save unavailable after presence",
                        lambda:api.state_control(peer.owned_sample(),peer.app,"Guardar rápido",True),22)
            if api.active_focus(peer.d,peer.app) not in ("game","app-window"):
                raise lab.Fail("solo quick-save lost Player focus; no tap sent")
            peer.d.tap(*lab.center(row))
            api.expect_new(peer.d,old,("QUICK_STATE_PERSISTED",),"solo quick-save did not persist the synthetic game")
            peer.original_surface()
        audit("both-solo-saves")
        lab.step("PASS player_presence_solo: both original cartridge cores stayed solo and saved after nearby acceptance/cancel")
    except lab.Fail:
        for peer in peers:
            raw=peer.d.run("logcat","-d","-v","raw","-s","MakerPresenceProbe:I",seconds=7,optional=True)
            lab.step(f"INFO actual Player presence role {peer.role}: "+transition(raw))
        raise


def run(args):
    aosp=None
    if args.aosp_standard:
        aosp=runpy.run_path(str(Path(__file__).with_name("check-aosp-presence-ready.py")))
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
        host,guest=(Peer(d,i) for i,d in enumerate(devices))
        peers=(host,guest)
        try:
            with ThreadPoolExecutor(max_workers=2) as pool:
                ips=list(pool.map(lambda item:dual["provision_wifi"](*item),zip(devices,(0,1))))
            if len(set(ips))!=2:
                raise lab.Fail("presence probe needs distinct real WLAN addresses")
            if aosp is not None:
                for peer in peers:peer.stage="aosp-before-install"
                def preflight(peer):
                    try:aosp["wait_ready"](peer.d,peer.role)
                    except RuntimeError as e:raise lab.Fail(str(e)) from None
                with ThreadPoolExecutor(max_workers=2) as pool:
                    list(pool.map(preflight,peers))
                lab.step("PASS aosp_before_install: both API35 x86_64, user unlocked, PM/NSD binder and stable AOSP launcher; WLAN ready")
            for peer in peers:
                peer.stage="install"
                peer.d.run("install","--no-streaming",str(apk),seconds=80)
                peer.stage="launch"
                launch=peer.d.run("shell","am","start","-W","-n",COMPONENT,seconds=30)
                if not re.search(rb"(?m)^Status:[ \t]*ok[ \t]*\r?$",launch or b""):
                    raise lab.Fail(f"presence probe role {peer.role}: test Activity launch not acknowledged")
                peer.stage="launch-acknowledged"
            lab.step("PASS minimal_presence_network: two distinct WLAN peers, no relay, ROM, Player or fullscreen")
            with ThreadPoolExecutor(max_workers=2) as pool:
                list(pool.map(lambda peer:peer.await_initial(),peers))
            lab.step("PASS minimal_presence_startup: both exact Activity views and focus were stable before UI actions")
            for peer in peers:peer.stage="exercise"
            exercise(host,guest)
        except (lab.Fail,subprocess.TimeoutExpired,OSError):
            for peer in peers:
                d=peer.d
                raw=d.run("logcat","-d","-v","raw","-s","MakerPresenceProbe:I",seconds=7,optional=True)
                nodes=d.dump()
                owned=[label for label in (HOME,presence.SEARCH,"Cerrar","No hay una única Wi-Fi válida")
                       if presence.unique(nodes,APP,label) is not None]
                wm=dual["active_focus"](d,APP)
                os_status=dual["diagnose_app_error"](d,APP) if wm=="app-error" else "none"
                start=peer.start_state
                lab.step(f"INFO minimal presence role {peer.role}: stage={peer.stage} startup-before={start[0]} "
                         f"startup-after={start[1]} startup-owner={start[2]} startup-markers={start[3]}; "+transition(raw)+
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
    request_prompt=n(presence.ACCEPT)
    reject=n("RECHAZAR",resource="android:id/button2")
    approve=n("ACEPTAR",resource="android:id/button1")
    assert owner_button([request_prompt,reject],"player",presence.ACCEPT,"Rechazar") is reject
    assert owner_button([shown,reject],"player",presence.SEARCH,"Rechazar") is None
    class ModalPeer(Peer):
        def owned_sample(self):return self.nodes
    modal=ModalPeer(None,0)
    modal.nodes=[request_prompt,reject]
    assert modal.get(presence.ACCEPT,"Rechazar") is None
    modal.nodes.append(approve)
    assert modal.get(presence.ACCEPT,"Rechazar") is reject
    assert modal.get(presence.ACCEPT,"Aceptar") is approve
    modal.nodes=[n(presence.ACCEPTED),accented,n("PEGAR INVITACIÓN",resource="android:id/button1")]
    assert modal.get(presence.ACCEPTED,"Crear invitación") is None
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
    focus="exact-activity"
    def startup_tree(offset):
        row=[n(HOME,cls="android.widget.TextView"),n("Buscar personas"),n("Mostrarme disponible")]
        for i,element in enumerate(row):
            y=50+60*i+offset
            element.set("bounds",f"[20,{y}][270,{y+40}]")
        return row
    first=startup_tree(0)
    rotated=startup_tree(23)
    a=initial_view(focus,focus,"player",first)
    b=initial_view(focus,focus,"player",rotated)
    assert a is not None and b is not None and a!=b
    assert initial_view(focus,focus,"player",first[:-1]) is None
    assert initial_view(focus,focus,"player",first+[first[-1]]) is None
    assert initial_view(focus,focus,"player+android",first) is None
    g=StableInitialView()
    for (pre,post,owner,tree) in (("unknown","unknown","empty",[]),
                                  (focus,"app-error","android",first),
                                  (focus,focus,"player",first),
                                  (focus,focus,"player",rotated),
                                  (focus,focus,"player",rotated[:-1]),
                                  ("foreign-window","foreign-window","foreign",rotated),
                                  (focus,focus,"player",rotated)):
        assert g.observe(initial_view(pre,post,owner,tree)) is None
    assert g.observe(initial_view(focus,focus,"player",rotated)) is True
    class ErrorDevice:
        def __init__(self):self.dump_calls=0;self.actions=[]
        def run(self,*cmd,**kwargs):
            self.actions.append(cmd)
            return b" mCurrentFocus=Window{abc u0 Application Not Responding: other.pack}\n"
        def dump(self):self.dump_calls+=1;return []
    d=ErrorDevice()
    peer=Peer(d,1)
    assert initial_focus(d)=="app-error"
    try:peer.await_initial(seconds=.08)
    except lab.Fail:pass
    else:raise AssertionError("foreign Android error passed startup")
    assert d.dump_calls==0 and all(cmd[:3]==("shell","dumpsys","window") for cmd in d.actions)
    assert transition(b"SEARCH_CLICK 10\nNSD_FOUND_CALLBACK 20\nFOUND_TYPE_OTHER 20\nFOUND_TYPE_REFUSED 20") == (
        "SEARCH_CLICK(+0ms) > NSD_FOUND_CALLBACK(+10ms) > FOUND_TYPE_OTHER(+10ms) > FOUND_TYPE_REFUSED(+10ms)")
    assert transition(b"SEARCH_CLICK 10\nNSD_FOUND_CALLBACK 20\nFOUND_TYPE_CANONICAL 21\n"
                      b"FOUND_ROW_ADMITTED 23\nFOUND_LIST_RENDERED 25 secret")==(
        "SEARCH_CLICK(+0ms) > NSD_FOUND_CALLBACK(+10ms) > FOUND_TYPE_CANONICAL(+11ms) > FOUND_ROW_ADMITTED(+13ms)")
    assert classify_order("browser-ended",("SEARCH_CLICK","NSD_DISCOVERY_ACTIVE","PRESENCE_EXPIRED"),"home")=="search-expired-before-row"
    assert classify_order("browser-ended",("SEARCH_CLICK","NSD_DISCOVERY_ACTIVE","PRESENCE_FAILED"),"home")=="search-ended-unclassified"
    assert classify_order("row-deadline",("SEARCH_CLICK","NSD_DISCOVERY_ACTIVE"),"browser")=="no-found-callback-on-live-search"
    assert classify_order("row-deadline",("NSD_FOUND_CALLBACK","FOUND_TYPE_REFUSED"),"browser")=="found-callback-not-admitted"
    assert classify_order("row-deadline",("FOUND_ROW_ADMITTED","FOUND_LIST_RENDERED"),"browser")=="list-rendered-without-exact-alias-control"
    for order in ("publisher-first","browser-first"):
        calls=[]
        class Side:
            def __init__(self,side):self.side=side
            def original_surface(self):calls.append(self.side+"-home")
            def browse(self):calls.append("guest-browse-active")
            def announce(self):
                calls.append("host-registration-complete")
                return "Jugador abcdef",0
            def await_peer(self,alias):
                assert alias=="Jugador abcdef";calls.append("peer-outcome")
                return "seen" if order=="publisher-first" else "browser-ended"
            def order_summary(self,alias,outcome):
                return classify_order(outcome,("NSD_DISCOVERY_ACTIVE","PRESENCE_EXPIRED"),"home")
            def order_tail(self,_):return ()
            def close_order_surface(self,alias,advertiser):
                assert advertiser==(self.side=="host")
                calls.append(self.side+"-closed")
        observed=order_trial(Side("host"),Side("guest"),order)
        expected=["host-registration-complete","guest-browse-active"]
        assert calls==["host-home","guest-home"]+(expected if order=="publisher-first" else expected[::-1])+[
                       "peer-outcome","guest-closed","host-closed"]
        assert observed==("exact-alias-observed" if order=="publisher-first" else "search-expired-before-row")
    print("PASS independent opposite order, fresh/closed sessions and classified expiry vs no callback")
    print("PASS plain Activity late focus/rotation/partial XML, duplicate controls and foreign ANR without action")
    print("PASS minimal presence owner/selector negatives and safe distinct tap, Wi-Fi, NSD and UI phase causes")


def main():
    if sys.argv[1:]==["--self-test"]:
        self_test()
        return
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--aosp-standard",action="store_true")
    for key in ("adb","host-serial","guest-serial"):parser.add_argument("--"+key,required=True)
    for key in ("materials","private"):parser.add_argument("--"+key,required=True,type=Path)
    try:run(parser.parse_args())
    except (lab.Fail,subprocess.TimeoutExpired,OSError) as exc:
        print("FAIL "+(str(exc) if isinstance(exc,lab.Fail) else "presence probe ADB/host transport error"),file=sys.stderr)
        raise SystemExit(1)


if __name__=="__main__":main()
