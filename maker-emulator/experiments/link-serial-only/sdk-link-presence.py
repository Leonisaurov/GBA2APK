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


def idle(nodes,app):
    return (unique(nodes,app,TITLE) is not None and
            unique(nodes,app,"Volver",True) is not None and
            unique(nodes,app,"Desactivar Link",True) is not None and
            all(list_item(nodes,app,label) is not None for label in OPTIONS))


def run(api,devices,apps):
    lab=api.lab
    host,guest=devices
    ha,ga=apps
    initials=[api.events(d) for d in devices]

    def clean():
        for d,initial in zip(devices,initials):
            ev=api.events(d)
            if (ev[:len(initial)]!=initial or any(x in ev for x in api.LINK_TRAFFIC) or
                    ev.count("CORE_OPEN")!=1 or api.AMBER in ev or api.GREEN in ev or api.RED in ev):
                raise lab.Fail("presence opened game transport, advanced game, restarted core or lost evidence")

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
        clean()
        node(guest,ga,alias,"Enviar solicitud")
        return alias

    enter(host,ha,0,"Mostrarme disponible")
    node(host,ha,ASK,"Cancelar")
    api.foreground_controls(host,ha)
    clean()
    lab.step("PASS presence_cancel_opt_in: explicit availability consent can be dismissed")
    request()
    node(host,ha,ACCEPT,"Rechazar",timeout=10)
    api.foreground_controls(host,ha);api.foreground_controls(guest,ga)
    clean()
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
    clean()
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
    clean()
    node(guest,ga,SEARCH,"Cerrar")
    api.foreground_controls(guest,ga)
    clean()
    lab.step("PASS presence_expiry: advertiser returned solo and remote alias disappeared in the still-open browser")
