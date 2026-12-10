"""Real Android peer presence in the dual Link lab; does not start a game cable."""
import re
import time

ALIASES=re.compile(r"Jugador [0-9a-f]{6}")
OPTIONS=("Buscar personas","Mostrarme disponible","Crear invitación","Pegar invitación")
TITLE="Cable Link por red local"
SEARCH="Personas disponibles"
ASK="¿Mostrarte en esta red?"
ACCEPT="¿Aceptar solicitud de Link?"
ACCEPTED="Solicitud aceptada"
VISIBLE="Visible en esta red por un minuto. Nadie se conecta desde esta pantalla."


def unique(nodes,app,label,actionable=False):
    matches=[n for n in nodes if n.get("package")==app and n.get("text")==label and
             (not actionable or (n.get("enabled")=="true" and n.get("clickable")=="true"))]
    return matches[0] if len(matches)==1 else None


def list_item(nodes,app,label):
    lists=[n for n in nodes if n.get("package")==app and n.get("class")=="android.widget.ListView"]
    all_matches=[]
    for container in lists:
        parents={child:parent for parent in container.iter("node") for child in parent}
        for row in container.iter("node"):
            if row.get("package")==app and row.get("text")==label and row.get("enabled")=="true":
                target=row
                while target is not container and target.get("clickable")!="true":
                    target=parents.get(target,container)
                # A simple AlertDialog's ListView dispatches its enabled item even
                # when accessibility reports only the container as clickable.
                if target is container:target=row
                all_matches.append(target)
    return all_matches[0] if len(all_matches)==1 else None


def exact_native_button(nodes,app,label,button_id):
    matches=[n for n in nodes if n.get("package")==app and n.get("resource-id")==button_id and
             n.get("class")=="android.widget.Button" and n.get("clickable")=="true" and
             n.get("enabled")=="true" and n.get("text","").casefold()==label.casefold()]
    return matches[0] if len(matches)==1 else None


def idle(nodes,app):
    return (unique(nodes,app,TITLE) is not None and
            (exact_native_button(nodes,app,"Volver","android:id/button2") is not None or
             unique(nodes,app,"Volver",True) is not None) and
            (exact_native_button(nodes,app,"Desactivar Link","android:id/button3") is not None or
             unique(nodes,app,"Desactivar Link",True) is not None) and
            all(list_item(nodes,app,label) is not None for label in OPTIONS))


def guard_reason(api,before,current):
    if before is None or current is None:
        return "logcat_unavailable"
    if not before or not current:
        return "logcat_no_phase_markers"
    if current[:len(before)]!=before:
        return "logcat_shorter" if len(current)<len(before) else "logcat_prefix_changed"
    for name in api.LINK_TRAFFIC:
        if name in current:return "game_transport_"+name
    count=current.count("CORE_OPEN")
    if count!=1:return f"core_open_count_{count}"
    for marker in (api.AMBER,api.GREEN,api.RED):
        if marker in current:return "fixture_phase_"+marker
    return None


def observation_note(ev):
    if ev is None:return "unavailable"
    return f"{len(ev)}-markers/{ev.count('CORE_OPEN')}-core-open"


def assert_clean(api,d,before,where,role):
    current=api.phase_observation(d)
    reason=guard_reason(api,before,current)
    if reason is not None:
        # Second snapshot helps distinguish transient Debug Bridge loss from
        # a stable invalid ledger, but cannot turn a failed read into PASS.
        again=api.phase_observation(d)
        diagnostic=guard_reason(api,before,again) or "original_sequence_recovered"
        raise api.lab.Fail(f"presence {where} role {role}: {reason}; baseline={observation_note(before)} "
                           f"first={observation_note(current)} recheck={observation_note(again)}:{diagnostic}")
    return current[len(before):]


def run(api,devices,apps):
    lab=api.lab
    host,guest=devices
    ha,ga=apps
    initials=[api.phase_observation(d) for d in devices]

    def clean(where):
        return [assert_clean(api,d,initial,where,role)
                for role,(d,initial) in enumerate(zip(devices,initials))]

    clean("baseline")

    def node(d,app,prompt,label,timeout=20,list_row=False):
        def get():
            nodes=d.dump()
            if api.ui_owner(nodes,app)!="player" or unique(nodes,app,prompt) is None:return None
            return list_item(nodes,app,label) if list_row else unique(nodes,app,label,True)
        def checked():
            item=get()
            return item if item is not None and api.active_focus(d,app) in ("game","app-window") else None
        item=lab.wait("presence selector unavailable: "+("synthetic peer row" if ALIASES.fullmatch(label) else label),
                      checked,timeout)
        d.tap(*lab.center(item))

    def enter(d,app,role,label):
        api.enter_link(d,app,role)
        node(d,app,TITLE,label,list_row=True)

    def seen_alias():
        nodes=host.dump()
        if api.ui_owner(nodes,ha)!="player" or unique(nodes,ha,VISIBLE) is None:return None
        aliases={n.get("text") for n in nodes if n.get("package")==ha and ALIASES.fullmatch(n.get("text",""))}
        return next(iter(aliases)) if len(aliases)==1 else None

    def start():
        enter(host,ha,0,"Mostrarme disponible")
        node(host,ha,ASK,"Disponible")
        opened=time.monotonic()
        return lab.wait("presence host did not show an explicit random alias",seen_alias,12),opened

    def request():
        alias,_=start()
        enter(guest,ga,1,"Buscar personas")
        node(guest,ga,SEARCH,alias,22,list_row=True)
        # Merely selecting a presence row reveals the not-verified warning.
        if seen_alias()!=alias:
            raise lab.Fail("presence row selection sent a request without explicit confirmation")
        clean("before-send")
        node(guest,ga,alias,"Enviar solicitud")
        return alias

    enter(host,ha,0,"Mostrarme disponible")
    node(host,ha,ASK,"Cancelar")
    api.foreground_controls(host,ha)
    fresh=clean("cancel-to-solo")
    if ("PRESENCE_CONSENT_OPEN" not in fresh[0] or "PRESENCE_CONSENT_CANCEL" not in fresh[0] or
        fresh[0].index("PRESENCE_CONSENT_OPEN")>=fresh[0].index("PRESENCE_CONSENT_CANCEL")):
        raise lab.Fail("presence cancel-to-solo: exact consent Cancel callback not proven")
    if any(name in part for part in fresh for name in
           ("PRESENCE_AVAILABLE_START","PRESENCE_SEARCH_START","PRESENCE_KNOCK_BOUND")):
        raise lab.Fail("presence cancel-to-solo: cancellation started presence network work")
    lab.step("PASS presence_cancel_opt_in: explicit Cancel returned solo with no presence listen or game transport")
    request()
    node(host,ha,ACCEPT,"Rechazar",timeout=10)
    api.foreground_controls(host,ha);api.foreground_controls(guest,ga)
    clean('reject-to-solo')
    lab.step("PASS presence_reject: discovered exact peer, explicitly requested, rejected and returned both to same solo sessions")
    request()
    node(host,ha,ACCEPT,"Aceptar",timeout=10)
    for d,app,expected,forbidden in ((host,ha,"Crear invitación","Pegar invitación"),
                                    (guest,ga,"Pegar invitación","Crear invitación")):
        def handoff():
            nodes=d.dump()
            return True if (api.ui_owner(nodes,app)=="player" and unique(nodes,app,ACCEPTED) is not None and
                            unique(nodes,app,expected,True) is not None and unique(nodes,app,forbidden) is None) else None
        lab.wait("presence approval must lead only to manual invitation handoff",handoff,18)
    clean('accept-handoff')
    lab.step("PASS presence_accept: explicit approval shows manual invitation handoff, no game transport started")
    for d,app in zip(devices,apps):
        node(d,app,ACCEPTED,"Cerrar")
        api.foreground_controls(d,app)

    alias,opened=start()
    # Begin the search near the end of the one-minute announce lease so
    # search remains alive long enough to prove onServiceLost after expiry.
    time.sleep(max(0,opened+33-time.monotonic()))
    enter(guest,ga,1,"Buscar personas")
    def visible_in_search():
        nodes=guest.dump()
        return (unique(nodes,ga,SEARCH) is not None and list_item(nodes,ga,alias) is not None)
    lab.wait("presence expiry control: exact alias never appeared before expiry",visible_in_search,18)
    api.foreground_controls(host,ha)
    if seen_alias() is not None:raise lab.Fail("presence expiry: advertiser still shows its alias")
    def absent_while_searching():
        nodes=guest.dump()
        return unique(nodes,ga,SEARCH) is not None and list_item(nodes,ga,alias) is None
    lab.wait("presence expiry: stale remote alias still visible or browser already closed",absent_while_searching,25)
    clean('expired-alias')
    node(guest,ga,SEARCH,"Cerrar")
    api.foreground_controls(guest,ga)
    clean('expiry-to-solo')
    lab.step("PASS presence_expiry: advertiser returned solo and remote alias disappeared in the still-open browser")
