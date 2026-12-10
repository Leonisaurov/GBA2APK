#!/usr/bin/env python3
"""Replay entire minimal presence exercise through real Peer/Device/selector/wait functions.

Only the ADB subprocess boundary, wall-clock and peer Android UI/NSD responses are
simulated. This catches harness wiring faults, not Android/network regressions.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
import runpy
import subprocess
import unittest
from unittest.mock import patch
from xml.etree import ElementTree as ET


unit=runpy.run_path(str(Path(__file__).with_name("sdk-link-minimal-presence.py")))
lab=unit["lab"]
APP=unit["APP"]
COMPONENT=unit["COMPONENT"]
HOME=unit["HOME"]
p=unit["presence"]
ROLE=("emulator-5580","emulator-5582")


class FakeAdb:
    def __init__(self,leaked=False,expired_row=False,stale=False,inverse_absent=False):
        self.t=0.0
        self.views=["home","home"]
        self.events=[[],[]]
        self.touch=[]
        self.end=[0,0]
        self.alias=None
        self.index=0
        self.leaked=leaked
        self.expired_row=expired_row
        self.stale=stale
        self.inverse_absent=inverse_absent
        self.browsed_when_host_was_home=False
        if stale:self.mark(1,"NSD_DISCOVERY_ACTIVE")
        self.gate_expired=False
        self.negative_supply=False
        self.callbacks=[]

    def mark(self,who,label):
        self.events[who].append(f"{label} {round(self.t*1000)}".encode())

    def now(self):return self.t

    def advance(self,duration):
        self.t+=duration
        self.refresh()

    def refresh(self):
        for who,view in enumerate(self.views):
            if view in ("ad","search") and self.t+1e-5>=self.end[who]:
                if who==0 and view=="ad":self.gate_expired=True
                self.mark(who,"PRESENCE_EXPIRED")
                self.views[who]="home"

    def package_for(self,who):
        return APP

    def node(self,who,path,kind,text,resource="",tap=False):
        y=(len(self.touchmap)+1)*24
        # Unique vertical point for every instantiated node, including non-buttons.
        node=ET.SubElement(path,"node",{"bounds":f"[10,{y}][134,{y+18}]",
            "package":self.package_for(who),"class":"android.widget."+kind,"text":text,"resource-id":resource,
            "clickable":str(tap).lower(),"enabled":"true"})
        self.touchmap[lab.center(node)]=text
        return node

    def xml(self,who):
        self.refresh()
        tree=ET.Element("hierarchy")
        state=self.views[who]
        self.touchmap={}
        a=lambda label:self.node(who,tree,"TextView",label)
        b=lambda label,role:self.node(who,tree,"Button",label.upper(),f"android:id/button{role}",True)
        if state=="home":
            a(HOME)
            for label in ("Buscar personas","Mostrarme disponible"):
                self.node(who,tree,"Button",label,tap=True)
        elif state=="ask":a(p.ASK);b("Cancelar",2);b("Disponible",1)
        elif state=="ad":a(self.alias);a(p.VISIBLE);b("Cerrar",2)
        elif state=="search":
            a(p.SEARCH);b("Cerrar",2)
            menu=self.node(who,tree,"ListView","")
            visible=(self.views[0]=="ad" and not (self.inverse_absent and self.browsed_when_host_was_home))
            if visible or self.expired_row and self.gate_expired:
                self.node(who,menu,"TextView",self.alias)
            elif self.leaked and self.index==0:
                self.negative_supply=True
                self.node(who,menu,"TextView","Jugador abcdef")
            else:self.node(who,menu,"TextView","Buscando…")
        elif state=="peer":a(self.alias);b("Enviar solicitud",1);b("Cancelar",2)
        elif state=="await":a("Solicitud de Link");b("Cancelar",2)
        elif state=="confirm":a(p.ACCEPT);b("Rechazar",2);b("Aceptar",1)
        elif state=="accepted":
            a(p.ACCEPTED);b("Cerrar",2);b("Crear invitación" if who==0 else "Pegar invitación",1)
        else:raise AssertionError(state)
        return ET.tostring(tree,encoding="utf-8")

    def tapped(self,who,xy):
        self.xml(who)
        action=self.touchmap[xy]
        state=self.views[who]
        self.touch.append((who,state,action))
        label=action.casefold()
        if state=="home" and who==1 and label=="buscar personas":
            self.views[1]="search"
            self.browsed_when_host_was_home=self.views[0]=="home"
            self.end[1]=self.t+60
            self.mark(1,"SEARCH_CLICK")
            if not self.stale:self.mark(1,"NSD_DISCOVERY_ACTIVE")
        elif state=="home" and who==0 and label=="mostrarme disponible":
            self.views[0]="ask";self.mark(0,"ANNOUNCE_CLICK")
        elif state=="ask" and label=="cancelar":
            self.views[0]="home"
        elif state=="ask" and label=="disponible":
            self.index+=1
            self.alias=f"Jugador {self.index:06x}"
            self.views[0]="ad"
            self.end[0]=self.t+60
            self.mark(0,"HOST_NSD_REGISTERED")
        elif state in ("ad","search","accepted") and label=="cerrar":
            self.views[who]="home"
        elif state=="search" and who==1 and action==self.alias:
            self.views[1]="peer"
        elif state=="peer" and label=="enviar solicitud" and who==1 and self.views[0]=="ad":
            self.views[:]=["confirm","await"]
            self.mark(1,"SEND_CLICK");self.mark(0,"HOST_APPROVAL_DIALOG_SHOWN")
        elif state=="confirm" and who==0 and label in ("rechazar","aceptar"):
            self.callbacks.append(label)
            self.views[:]=["accepted","accepted"] if label=="aceptar" else ["home","home"]
            self.mark(0,"HOST_APPROVE_CLICK" if label=="aceptar" else "HOST_REJECT_CLICK")
        else:raise AssertionError((who,state,action))

    def invoke(self,cmd,**kw):
        assert cmd[:2]==["fake-adb","-s"] and kw.get("timeout") is not None
        who=ROLE.index(cmd[2]);args=cmd[3:]
        stdout=b""
        if args[:2]==["shell","dumpsys"]:
            stdout=f"mCurrentFocus=Window{{1cd u0 {COMPONENT}}}\n".encode()
        elif args[:4]==["logcat","-d","-v","raw"]:
            assert args[4:]==["-s","MakerPresenceProbe:I"]
            stdout=b"\n".join(self.events[who])+b"\n"
        elif args[:3]==["shell","uiautomator","dump"]:pass
        elif args[:1]==["pull"]:
            Path(args[-1]).write_bytes(self.xml(who))
        elif args[:3]==["shell","rm","-f"]:pass
        elif args[:3]==["shell","input","tap"]:
            self.tapped(who,tuple(args[3:]))
        else:raise AssertionError(f"unexpected or mutable device command: {args[:3]}")
        return subprocess.CompletedProcess(cmd,0,stdout,b"")


class PlayerAdb(FakeAdb):
    APPS=("app.gbamaker.game.g0001020304050607","app.gbamaker.game.g08090a0b0c0d0e0f")

    def __init__(self,auto_game=False):
        super().__init__()
        self.auto_game=auto_game
        self.game=[["APP_READY","CORE_OPEN","FIXTURE_BLUE_IN_CANVAS"] for _ in ROLE]

    def package_for(self,who):return self.APPS[who]

    def xml(self,who):
        state=self.views[who]
        if state not in ("home","toolbar","options","editor","saves"):return super().xml(who)
        self.touchmap={}
        tree=ET.Element("hierarchy")
        node=lambda k,label,rid="",tap=False:self.node(who,tree,k,label,rid,tap)
        if state=="home":node("Button","Menú del juego",tap=True)
        elif state=="toolbar":
            node("Button","Cerrar menú del juego",tap=True)
            node("Button","Link",tap=True);node("Button","Partidas",tap=True)
        elif state=="options":
            node("TextView",p.TITLE)
            node("Button","VOLVER","android:id/button2",True)
            node("Button","DESACTIVAR LINK","android:id/button3",True)
            items=node("ListView","")
            for label in p.OPTIONS:self.node(who,items,"TextView",label)
        elif state=="editor":
            node("TextView","Pega la invitación")
            node("Button","VOLVER","android:id/button2",True)
            node("Button","UNIRME","android:id/button1",True)
        elif state=="saves":
            node("Button","Cerrar Partidas",tap=True)
            node("Button","Guardar rápido",tap=True)
        return ET.tostring(tree,encoding="utf-8")

    def tapped(self,who,xy):
        self.xml(who);action=self.touchmap[xy];state=self.views[who]
        if state not in ("home","toolbar","options","editor","saves"):
            super().tapped(who,xy)
            if state=="ask" and action=="CANCELAR":self.game[who].append("PRESENCE_CONSENT_CANCEL")
            if self.auto_game and state=="confirm" and action=="ACEPTAR":
                self.game[0].append("ATTEMPT_STARTED")
            return
        self.touch.append((who,state,action))
        if state=="home" and action=="Menú del juego":self.views[who]="toolbar"
        elif state=="toolbar" and action=="Link":self.views[who]="options"
        elif state=="toolbar" and action=="Partidas":self.views[who]="saves"
        elif state=="options" and action=="Buscar personas":
            self.views[who]="search"
            self.browsed_when_host_was_home=self.views[0]=="home"
            self.end[who]=self.t+60
            self.mark(who,"SEARCH_CLICK");self.mark(who,"NSD_DISCOVERY_ACTIVE")
        elif state=="options" and action=="Mostrarme disponible":
            self.views[who]="ask";self.mark(who,"ANNOUNCE_CLICK")
            self.game[who].append("PRESENCE_CONSENT_OPEN")
        elif state=="options" and action=="Pegar invitación":self.views[who]="editor"
        elif state=="editor" and action=="VOLVER":self.views[who]="home"
        elif state=="saves" and action=="Guardar rápido":
            self.game[who].append("QUICK_STATE_PERSISTED");self.views[who]="home"
        else:raise AssertionError((who,state,action))

    def invoke(self,cmd,**kw):
        who=ROLE.index(cmd[2]);args=cmd[3:]
        if args[:2]==["shell","dumpsys"]:
            component=self.APPS[who]+"/com.gitsnup.mgbaandroid.DirectActivity"
            return subprocess.CompletedProcess(cmd,0,f"mCurrentFocus=Window{{1cd u0 {component}}}\n".encode(),b"")
        if args==["logcat","-d","-v","raw","-s","MakerLinkLab:I"]:
            return subprocess.CompletedProcess(cmd,0,"\n".join(self.game[who]).encode(),b"")
        return super().invoke(cmd,**kw)


class CompleteExercise(unittest.TestCase):
    def exercise(self,sim,fail=None):
        self.lines=[]
        with TemporaryDirectory() as tmp, patch.object(subprocess,"run",side_effect=sim.invoke), \
             patch.object(unit["time"],"monotonic",side_effect=sim.now), \
             patch.object(unit["time"],"sleep",side_effect=sim.advance), \
             patch.object(lab,"step",side_effect=self.lines.append):
            work=[Path(tmp)/str(i) for i in range(2)]
            for path in work:path.mkdir()
            peers=[unit["Peer"](lab.Device("fake-adb",ROLE[i],work[i]),i) for i in range(2)]
            for peer in peers:peer.await_initial()
            if fail:
                with self.assertRaisesRegex(lab.Fail,fail):unit["exercise"](*peers)
            else:unit["exercise"](*peers)

    def test_real_peers_browse_announce_send_reject_accept_expire(self):
        sim=FakeAdb()
        self.exercise(sim)
        self.assertEqual(sim.callbacks,["rechazar","aceptar"])
        self.assertEqual(sim.views,["home","home"])
        self.assertEqual(sum(1 for x in sim.touch if x[2]=="ENVIAR SOLICITUD"),2)
        self.assertTrue(sim.gate_expired)
        out="\n".join(self.lines)
        for expected in ("minimal_presence_opt_in","publisher-first: exact-alias-observed",
                         "browser-first: exact-alias-observed","minimal_presence_reject",
                         "minimal_presence_accept","minimal_presence_expiry"):
            self.assertIn(expected,out)
        self.assertNotIn("Jugador",out)

    def full_player(self,sim,failure=None):
        from types import SimpleNamespace
        runner=runpy.run_path(str(Path(__file__).with_name("sdk-link-dual.py")))
        api=SimpleNamespace(**runner)
        self.lines=[]
        with TemporaryDirectory() as tmp, patch.object(subprocess,"run",side_effect=sim.invoke), \
             patch.object(unit["time"],"monotonic",side_effect=sim.now), \
             patch.object(unit["time"],"sleep",side_effect=sim.advance), \
             patch.object(api.lab,"step",side_effect=self.lines.append):
            paths=[Path(tmp)/str(i) for i in range(2)]
            for path in paths:path.mkdir()
            devices=[api.lab.Device("fake-adb",ROLE[i],paths[i]) for i in range(2)]
            try:
                if failure:
                    with self.assertRaisesRegex(api.lab.Fail,failure):unit["run_player"](api,devices,sim.APPS)
                else:unit["run_player"](api,devices,sim.APPS)
            finally:
                unit["run_player"].__globals__["lab"]=lab

    def test_shared_flow_drives_two_actual_player_adapters_and_manual_solo(self):
        sim=PlayerAdb()
        self.full_player(sim)
        self.assertEqual(sim.callbacks,["rechazar","aceptar"])
        self.assertEqual(sim.views,["home","home"])
        self.assertTrue(all("QUICK_STATE_PERSISTED" in stream for stream in sim.game))
        self.assertEqual(sum(x[1:] == ("options","Pegar invitación") for x in sim.touch),2)
        self.assertTrue(any("player_presence_manual" in line for line in self.lines))
        self.assertTrue(any("player_presence_solo" in line for line in self.lines))

    def test_player_nearby_accept_cannot_be_reported_green_if_game_was_started(self):
        sim=PlayerAdb(auto_game=True)
        self.full_player(sim,"accept-handoff.*game_transport_ATTEMPT_STARTED")
        self.assertFalse(any("player_presence_manual" in line for line in self.lines))
        self.assertFalse(any("QUICK_STATE_PERSISTED" in stream for stream in sim.game))

    def test_live_browser_negative_control_is_distinct_from_expiry(self):
        sim=FakeAdb(inverse_absent=True)
        self.exercise(sim)
        self.assertEqual(sim.callbacks,["rechazar","aceptar"])
        self.assertTrue(any("browser-first: no-found-callback-on-live-search" in line for line in self.lines))
        self.assertTrue(any("minimal_presence_expiry" in line for line in self.lines))

    def test_cancel_no_announcement_negative(self):
        sim=FakeAdb(leaked=True)
        self.exercise(sim,"advertised a synthetic peer before opt-in")
        self.assertTrue(sim.negative_supply)
        self.assertEqual(sim.callbacks,[])

    def test_an_old_discovery_marker_does_not_authorize_new_session(self):
        sim=FakeAdb(stale=True)
        self.exercise(sim,"fresh NSD_DISCOVERY_ACTIVE callback not observed")
        self.assertEqual(sim.index,0)

    def test_expiry_requires_actual_removal_while_browser_still_open(self):
        sim=FakeAdb(expired_row=True)
        self.exercise(sim,"stale peer alias remained")
        self.assertEqual(sim.callbacks,["rechazar","aceptar"])
        self.assertFalse(any("minimal_presence_expiry" in line for line in self.lines))


if __name__=="__main__":unittest.main(verbosity=2)
