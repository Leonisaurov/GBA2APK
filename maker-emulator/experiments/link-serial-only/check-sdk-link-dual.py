#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import struct
import zlib
import unittest
from unittest import mock
import xml.etree.ElementTree as ET
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("dual",Path(__file__).with_name("sdk-link-dual.py"))
dual=importlib.util.module_from_spec(spec)
spec.loader.exec_module(dual)


class Dual(unittest.TestCase):
    def test_android_error_diagnostic_keeps_no_external_payload(self):
        app="app.gbamaker.game.g1234567890abcdef"
        def wm(title):
            return f"  mCurrentFocus=Window{{999 u0 {title}}}\n".encode()
        self.assertEqual(dual.focused_error(wm(f"Application Not Responding: {app}"),app),("anr","player"))
        self.assertEqual(dual.focused_error(wm("Application Error: com.example.private"),app),("error","other"))
        self.assertIsNone(dual.focused_error(wm("Application Error: com.example.a")+wm("Application Error: android"),app))
        raw=(f"1790000000.022 22 22 I am_anr: [0,42,{app},945,SECRET_TEXT]\n"
             "1790000001.001 22 22 I am_crash: [0,419,com.example.private,9,SECRET_TEXT]\n").encode()
        events=dual.error_events(raw,app)
        self.assertEqual(set(events.values()),{("am_anr","player"),("am_crash","other")})
        self.assertNotIn("SECRET_TEXT",repr(events))
        self.assertNotIn("com.example",repr(events))
        self.assertEqual(dual.memory_bucket(b"MemAvailable: 55001 kB\n"),"under-128MiB")
        self.assertEqual(dual.memory_bucket(b"MemAvailable: 55001 kB\nMemAvailable: 5 kB\n"),"unknown")

    def test_unlink_requires_explicit_guest_and_real_owner_stop(self):
        fell="PEER_CABLE_FELL_BACK_SOLO"
        stop="LOCAL_CABLE_OWNER_STOPPED"
        tap="USER_LINK_DISCONNECT"
        # Exact role-specific marker order from the otherwise green Wi-Fi run.
        self.assertTrue(dual.unlink_complete((fell,),0))
        self.assertTrue(dual.unlink_complete((tap,fell),1))
        self.assertTrue(dual.unlink_complete((tap,stop),1))
        for delta in (None,(),(tap,),(fell,),(stop,),(fell,tap),(stop,tap)):
            self.assertFalse(dual.unlink_complete(delta,1))
        self.assertFalse(dual.unlink_complete((stop,),0))
        for restart in ("CORE_OPEN","APP_PAIRED","LOCAL_CABLE_OWNER_STARTED"):
            for role,expected in ((0,(fell,)),(1,(tap,fell))):
                with self.assertRaises(dual.lab.Fail):
                    dual.unlink_complete(expected+(restart,),role)

    def test_post_unlink_exact_two_pairings_zero_restarts_one_core(self):
        pair=("APP_PAIRED","LOCAL_CABLE_OWNER_STARTED")
        old=("APP_READY","CORE_OPEN")+pair+("USER_LINK_DISCONNECT","LOCAL_CABLE_OWNER_STOPPED")
        for fresh in (pair,pair[::-1]):
            self.assertTrue(dual.relink_events_exact(old,old+fresh))
            self.assertTrue(dual.relink_events_exact(old,old+fresh+("LOCAL_CABLE_OWNER_STOPPED",)))
        for snapshot in (old,old+pair[:1],old+pair+pair,old[1:]+pair,
                         old+pair+("CORE_OPEN",),old+pair+("APP_READY",),
                         ("CORE_OPEN",)+old+pair):
            self.assertFalse(dual.relink_events_exact(old,snapshot))

    def test_post_unlink_checks_new_consent_and_same_exact_pid_after_two_stops(self):
        pair=("APP_PAIRED","LOCAL_CABLE_OWNER_STARTED")
        old=("APP_READY","CORE_OPEN")+pair+("USER_LINK_DISCONNECT","LOCAL_CABLE_OWNER_STOPPED")
        devices=(object(),object())
        apps=("app.gbamaker.game.host","app.gbamaker.game.guest")
        ips=("10.0.2.16","10.0.2.17")
        pids=(b"123",b"456")
        def run(last_pid,new_digest):
            seen={b"previous"}
            closing=mock.Mock()
            def authenticate(d,a,i,keys,decision):
                self.assertEqual((d,a,i,decision),(devices,apps,ips,"Aceptar"))
                self.assertEqual(keys,{b"previous"})
                if new_digest:keys.add(b"fresh")
            with patch.object(dual,"dismiss_idle_link") as dismiss, \
                 patch.object(dual,"authenticate_attempt",side_effect=authenticate), \
                 patch.object(dual,"events",side_effect=[old,old,old+pair,old+pair,old+pair,old+pair]), \
                 patch.object(dual,"player_pid",side_effect=[*pids,pids[0],last_pid]), \
                 patch.object(dual,"verify_disconnect",closing),patch.object(dual.lab,"step") as witness:
                if last_pid==pids[1] and new_digest:
                    dual.verify_post_unlink_repair(None,devices,apps,ips,seen,pids)
                    closing.assert_called_once_with(None,devices,apps)
                    witness.assert_called_once()
                else:
                    with self.assertRaises(dual.lab.Fail):
                        dual.verify_post_unlink_repair(None,devices,apps,ips,seen,pids)
                    witness.assert_not_called()
                self.assertEqual(dismiss.call_args_list,[mock.call(*x) for x in zip(devices,apps)])
        run(pids[1],True)
        run(b"789",True)
        run(pids[1],False)

    def test_player_pid_is_one_exact_disposable_player_process(self):
        d=mock.Mock()
        for result in (b"",None,b"0",b"2 3",b"7\n8"):
            d.run.return_value=result
            with self.assertRaises(dual.lab.Fail):
                dual.player_pid(d,"exact.app")
        d.run.return_value=b"123\n"
        self.assertEqual(dual.player_pid(d,"exact.app"),b"123")
        d.run.assert_called_with("shell","pidof","exact.app",seconds=5,optional=True)

    def test_dual_prepare_never_confirms_a_foreign_or_error_window(self):
        app="app.gbamaker.game.g1234567890abcdef"
        button=ET.Element("node",{"package":"android","resource-id":"android:id/ok",
            "class":"android.widget.Button","enabled":"true","clickable":"true","bounds":"[20,20][60,60]"})
        toolbar=ET.Element("node",{"package":app,"text":"Menú del juego","enabled":"true","clickable":"true"})
        resumed=f"topResumedActivity=ActivityRecord{{127 u0 {app}/.DirectActivity t2}}".encode()
        class Device:
            def __init__(self,phases):self.phases=iter(phases);self.taps=[]
            def dump(self):
                self.phase=next(self.phases)
                return [button] if self.phase in ("immersive-confirmation","app-error") else [toolbar]
            def run(self,*args,**kwargs):return resumed
            def tap(self,*xy):self.taps.append(xy)
        def finite(label,probe,_seconds):
            try:
                while not probe():pass
            except StopIteration:raise dual.lab.Fail(label)
        with mock.patch.object(dual.lab,"wait",side_effect=finite), \
             mock.patch.object(dual,"display_viewport",return_value=(720,400)), \
             mock.patch.object(dual,"active_focus",side_effect=lambda d,_:d.phase), \
             mock.patch.object(dual,"summarize_error",return_value="typed-only") as diagnose:
            ok=Device(("immersive-confirmation","game","app-error","game","game"))
            dual.prepare_game_focus(ok,app,0,{})
            self.assertEqual(ok.taps,[("40","40")])
            for states in (("game",),("game","app-error"),("app-error","app-error"),("other-window",)):
                not_ok=Device(states)
                with self.assertRaises(dual.lab.Fail):dual.prepare_game_focus(not_ok,app,1,{})
                self.assertEqual(not_ok.taps,[])
            self.assertEqual(diagnose.call_count,2)

    def test_virtual_wifi_requires_one_guest_net_assignment(self):
        def address(ip): return f"3: wlan0 inet {ip}/24".encode()
        self.assertEqual(dual.wifi_ip(address("10.0.2.17")),"10.0.2.17")
        for bad in (b"",address("10.0.2.2"),address("10.0.2.15"),address("192.168.0.17"),
                    address("10.0.2.16")+b"\n"+address("10.0.2.17")):
            with self.assertRaises(dual.lab.Fail):
                dual.wifi_ip(bad)

    def test_wifi_status_does_not_confuse_enablement_with_association(self):
        self.assertEqual(dual.wifi_status(b'Wifi is enabled\r\nWifi is connected to "AndroidWifi"\r\n'),(True,True))
        self.assertEqual(dual.wifi_status(b"Wifi is enabled\nWifi is connected to AndroidWifi"),(True,True))
        self.assertEqual(dual.wifi_status(b"Wifi is enabled\nWifi is connected to AnotherAP"),(True,False))
        self.assertEqual(dual.wifi_status(b'Wifi is disabled\nWifi is connected to "AndroidWifi"'),(False,False))
        self.assertEqual(dual.wifi_status(None),(False,False))

    def test_provision_requests_lab_ap_once_and_waits_for_dhcp(self):
        enabled=b"Wifi is enabled\nWifi is not connected"
        associated=b'Wifi is enabled\nWifi is connected to "AndroidWifi"'
        class Device:
            rows=iter((b"Wifi is disabled",enabled,enabled,enabled,associated))
            ips=iter((b"",b"4: wlan0 inet 10.0.2.17/24"))
            requested=0
            def run(self,*cmd,**kwargs):
                if cmd[-1]=="status":
                    return next(self.rows)
                if cmd[-1]=="wlan0":
                    return next(self.ips)
                if cmd[-1]=="open":
                    self.requested+=1
                return b""
        device=Device()
        with patch.object(dual.lab.time,"sleep"):
            self.assertEqual(dual.provision_wifi(device,1),"10.0.2.17")
        self.assertEqual(device.requested,1)

    def test_startup_focus_and_color_labels_never_emit_window_text(self):
        app="app.gbamaker.game.g1234567890abcdef"
        def window(name):
            return ("  mCurrentFocus=Window{123 u0 "+name+"}\r\n").encode()
        self.assertEqual(dual.focus_kind(window(app+"/com.gitsnup.mgbaandroid.DirectActivity"),app),"game")
        self.assertEqual(dual.focus_kind(window("com.android.systemui/.SomeDialog"),app),"system-window")
        self.assertEqual(dual.focus_kind(window("com.android.inputmethod.latin/.Ime"),app),"keyboard")
        self.assertEqual(dual.focus_kind(window("private-value"),app),"other-window")
        self.assertEqual(dual.focus_kind(None,app),"unknown")
        self.assertEqual(dual.color_kind((720,400,(0,0,255))),"blue")
        self.assertEqual(dual.color_kind((400,720,(0,0,255))),"portrait")
        self.assertEqual(dual.color_kind((720,400,(10,20,30))),"dark")
        self.assertEqual(dual.color_kind(None),"unavailable")

    def test_spatial_fixture_no_single_blue_pixel_or_solid_screen(self):
        w,h=360,200
        glyph=(14,17,17,31,17,17,17)
        def image(phase,mode,overlays=True):
            rgb={"blue":(0,0,255),"amber":(255,255,0),"green":(0,255,0)}[phase]
            k=1.125  # centered letterboxed GBA framebuffer, slightly smaller than max
            stream=bytearray()
            for y in range(h):
                stream.append(0)
                for x in range(w):
                    gx=(x-w/2)/k+120
                    gy=(y-h/2-4)/k+80
                    inside=0<=gx<240 and 0<=gy<160
                    color=rgb if inside else (0,0,0)
                    if mode=="dot":
                        color=rgb if (x,y)==(162,52) else (0,0,0)
                    if (mode=="glyph" and 100<=gx<140 and 52<=gy<108 and
                        glyph[int((gy-52)//8)]&(16>>int((gx-100)//8))):
                        color=(255,255,255)
                    if overlays and ((x-.17*w)**2+(y-.71*h)**2 < (.154*h)**2 or
                                     (x-.83*w)**2+(y-.67*h)**2 < (.09*h)**2 or
                                     (x-.70*w)**2+(y-.80*h)**2 < (.09*h)**2):
                        color=(22,22,88)  # drawn above game, must not count as background
                    stream.extend(color)
            def chunk(name,data):
                return struct.pack(">I",len(data))+name+data+struct.pack(">I",zlib.crc32(name+data))
            return (dual.lab.png.PNG+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,2,0,0,0))+
                    chunk(b"IDAT",zlib.compress(stream))+chunk(b"IEND",b""))
        for phase in ("blue","amber"):
            self.assertEqual(dual.lab.png.fixture(image(phase,"glyph")),(w,h,phase))
            self.assertEqual(dual.lab.png.fixture(image(phase,"solid"))[2],"unmatched")
        self.assertEqual(dual.lab.png.fixture(image("blue","dot"))[2],"unmatched")
        self.assertEqual(dual.lab.png.fixture(image("green","solid")),(w,h,"green"))

    def test_canvas_rounds_require_ordered_authenticated_states(self):
        expected=(dual.BLUE,"APP_PAIRED",dual.AMBER,dual.GREEN)
        self.assertTrue(dual.canvas_progress(("APP_READY",*expected),expected))
        self.assertFalse(dual.canvas_progress((dual.BLUE,dual.AMBER,"APP_PAIRED",dual.GREEN),expected))
        self.assertFalse(dual.canvas_progress((dual.BLUE,dual.AMBER,dual.GREEN),expected))
        with self.assertRaises(dual.lab.Fail):
            dual.canvas_progress((*expected,dual.RED),expected)

    def test_unlink_requires_a_new_host_transition_and_real_guest_button(self):
        accepted=(dual.BLUE,"APP_PAIRED",dual.AMBER,dual.GREEN)
        self.assertTrue(dual.canvas_progress(accepted+("PEER_CABLE_FELL_BACK_SOLO",),
                                           accepted+("PEER_CABLE_FELL_BACK_SOLO",)))
        for incomplete in (accepted,("PEER_CABLE_FELL_BACK_SOLO",)+accepted):
            self.assertFalse(dual.canvas_progress(incomplete,accepted+("PEER_CABLE_FELL_BACK_SOLO",)))
        self.assertFalse(dual.canvas_progress(accepted+("LOCAL_CABLE_OWNER_STOPPED",),
                           accepted+("USER_LINK_DISCONNECT","LOCAL_CABLE_OWNER_STOPPED")))

    def test_external_nomatch_never_claims_visual_pass(self):
        class Device:
            capture_state="decoded"
            def color(self,sampler): return (720,400,"unmatched")
            def run(self,*args,**kwargs): return b""
        with mock.patch.object(dual.lab,"step") as record:
            self.assertEqual(dual.external_frame(Device(),0,"test.app","blue"),(720,400))
        text=record.call_args.args[0]
        self.assertTrue(text.startswith("UNVERIFIED external_visual:"))
        self.assertIn("signature=unmatched",text)

    def test_fullscreen_confirmation_requires_exact_owner_button_window_and_resume(self):
        app="app.gbamaker.game.g1234567890abcdef"
        def window(title): return (f"  mCurrentFocus=Window{{abc u0 {title}}}\n").encode()
        direct=app+"/.DirectActivity"
        resume=(f"topResumedActivity=ActivityRecord{{aaa u0 {direct} t9}}\n").encode()
        node=ET.Element("node",{"package":"android","resource-id":"android:id/ok","class":"android.widget.Button",
                                  "enabled":"true","clickable":"true","bounds":"[120,60][180,100]"})
        self.assertEqual(dual.focus_kind(window("ImmersiveModeConfirmation"),app),"immersive-confirmation")
        self.assertEqual(dual.focus_kind(window("evil/ImmersiveModeConfirmation"),app),"other-window")
        self.assertEqual(dual.focus_kind(window("ImmersiveModeConfirmation")+window(direct),app),"unknown")
        self.assertTrue(dual.resumed_game(resume,app))
        self.assertFalse(dual.resumed_game(resume,app+"different"))
        self.assertIs(dual.fullscreen_prompt([node],(720,400)),node)
        for bad in (dict(package=app),{"resource-id":"android:id/button1"},
                    dict(clickable="false"),dict(bounds="[120,60][780,100]")):
            self.assertIsNone(dual.fullscreen_prompt([ET.Element("node",dict(node.attrib,**bad))],(720,400)))
        self.assertIsNone(dual.fullscreen_prompt([node,node],(720,400)))
        self.assertIsNone(dual.fullscreen_prompt([node],(400,720)))

        link=ET.Element("node",dict(node.attrib,package=app,text="Link"))
        toolbar=ET.Element("node",dict(node.attrib,package=app,text="Menú del juego"))
        class Device:
            frames=iter(([node],[toolbar],[link]))
            focus=iter(("immersive-confirmation","immersive-confirmation","game","app-window"))
            taps=[]
            def dump(self): return next(self.frames)
            def run(self,*args,**kwargs): return resume
            def tap(self,*xy): self.taps.append(xy)
        device=Device()
        with patch.object(dual,"display_viewport",return_value=(720,400)), patch.object(
                 dual,"active_focus",side_effect=lambda *args:next(device.focus)), patch.object(dual.lab.time,"sleep"):
            self.assertIs(dual.open_android_link_menu(device,app,0),link)
        self.assertEqual(device.taps,[("150","80"),("150","80")])

    def test_guest_form_waits_for_focus_before_typing_and_real_listener(self):
        app="app.gbamaker.game.g1234567890abcdef"
        token="gbalink1:10.0.2.17:4567:"+"A"*43+":"+"B"*32
        attrs={"package":app,"class":"android.widget.EditText","bounds":"[20,20][400,60]",
               "enabled":"true"}
        title=ET.Element("node",{"package":app,"text":"Pega la invitación"})
        button=ET.Element("node",{"package":app,"text":"Unirme","class":"android.widget.Button",
                                   "bounds":"[400,100][500,150]","clickable":"true","enabled":"true"})
        def text_ime(state):
            return (b"  mRequestedShowExplicitly=true mShowForced=false\n"
                    b"  mImeHiddenByDisplayPolicy=false\n  mInputShown="+state+b"\n")
        class Device:
            def __init__(self,scenario):
                self.scenario=scenario
                self.actions=[]
                self.samples=0
            def dump(self):
                self.samples+=1
                selected=("210","40") in self.actions and self.samples>=3 and self.scenario!="unfocused"
                typed=("text",) in self.actions
                value=(token[:-1] if self.scenario=="partial" else token) if typed else ""
                field=ET.Element("node",dict(attrs,text=value,focused=str(selected).lower()))
                return [title,button,field]
            def tap(self,*xy): self.actions.append(xy)
            def run(self,*a,**kw):
                if a[-1]=="input_method":
                    if self.scenario=="unknown-ime": return b"mInputShown=true"
                    return text_ime(b"false" if ("back",) in self.actions else b"true")
                if a[-1]=="4": self.actions.append(("back",))
                return b""
        def bounded_wait(label,probe,seconds):
            for _ in range(4):
                outcome=probe()
                if outcome is not None: return outcome
            raise dual.lab.Fail(label)
        available=[("210","40"),("text",)]
        for scenario,expected in (("normal",available+[("back",),("450","125")]),
                                  ("unknown-ime",available),("partial",available),
                                  ("unfocused",[("210","40")])):
            device=Device(scenario)
            def edited(actual,owner,provided):
                self.assertIs(actual,device)
                self.assertEqual(owner,app)
                self.assertEqual(provided,token)
                device.actions.append(("text",))
            with mock.patch.object(dual.lab,"wait",side_effect=bounded_wait), patch.object(dual.lab,"step") as log, patch.object(
                 dual,"set_invitation_text",side_effect=edited), patch.object(
                 dual,"active_focus",return_value="app-window"), patch.object(dual,"phases",return_value=["SUBMIT","INVITE_PARSED"]):
                if scenario=="normal": dual.enter(device,app,token)
                else:
                    with self.assertRaises(dual.lab.Fail): dual.enter(device,app,token)
            self.assertEqual(device.actions,expected)
            self.assertTrue(all(token not in str(call) for call in log.call_args_list))
            if scenario=="partial":
                self.assertIn("editor-state=partial",str(log.call_args_list[-1]))

    def test_helper_private_stdin_only_and_cleanup_on_refusal(self):
        app="app.gbamaker.game.g1234567890abcdef"
        token="gbalink1:10.0.2.17:4567:"+"A"*43+":"+"B"*32
        class Device:
            def __init__(self,success): self.calls=[]; self.success=success
            def run(self,*args,**kw):
                self.calls.append((args,kw))
                self.assert_no_secret(args)
                if "instrument" in args:
                    if self.success:
                        return b"INSTRUMENTATION_RESULT: link_lab_status=LINK_HELPER_SET_EXACT\nINSTRUMENTATION_CODE: -1\r\n"
                    return b"INSTRUMENTATION_RESULT: link_lab_status=LINK_HELPER_REFUSED_OVERWRITE\nINSTRUMENTATION_CODE: 0\n"
                return b""
            @staticmethod
            def assert_no_secret(args):
                assert all(token not in str(x) for x in args)
        for result in (True,False):
            device=Device(result)
            with mock.patch.object(dual.lab,"step"):
                if result: dual.set_invitation_text(device,app,token)
                else:
                    with self.assertRaisesRegex(dual.lab.Fail,"REFUSED_OVERWRITE"):
                        dual.set_invitation_text(device,app,token)
            self.assertEqual(len(device.calls),3)
            self.assertEqual(device.calls[0][1]["private"],token.encode())
            self.assertTrue(device.calls[-1][0][-1].endswith("rm -f files/guest-invite"))
            self.assertNotIn("private",device.calls[1][1])
        for bad in (None,b"LINK_HELPER_SET_EXACT",b"INSTRUMENTATION_RESULT: link_lab_status=LINK_HELPER_SET_EXACT\n"
                    b"INSTRUMENTATION_CODE: 0\n"):
            self.assertFalse(dual.helper_result(bad)[1])

    def test_invitation_editor_rejects_other_owner_or_duplicate_fields(self):
        app="app.gbamaker.game.g1234567890abcdef"
        title=ET.Element("node",{"package":app,"text":"Pega la invitación"})
        join=ET.Element("node",{"package":app,"text":"Unirme"})
        attrs={"package":app,"class":"android.widget.EditText","enabled":"true","focused":"true"}
        own=ET.Element("node",attrs)
        other=ET.Element("node",dict(attrs,package="other.app"))
        for nodes in ([title,join,other],[title,join,own,own],[join,own],[title,own]):
            self.assertIsNone(dual.invitation_editor(nodes,app))
        self.assertIs(dual.invitation_editor([title,join,own,other],app),own)

    def test_lifecycle_cursor_counts_new_auth_and_denies_forged_pair(self):
        old=("CORE_OPEN","APP_PAIRED","APP_PAUSED")
        with patch.object(dual,"events",return_value=old+("APP_RESUMED","APP_PAIRED")):
            self.assertEqual(dual.phase_delta(None,old),("APP_RESUMED","APP_PAIRED"))
        with patch.object(dual,"events",return_value=("APP_PAIRED","APP_RESUMED")):
            self.assertIsNone(dual.phase_delta(None,old))
        with patch.object(dual,"events",return_value=old+("WORKER_FAILED","APP_PAIRED")):
            with self.assertRaises(dual.lab.Fail):
                dual.expect_new(None,old,("WORKER_FAILED",),"denied must never pair",("APP_PAIRED",))
        raw=b"APP_PAIRED\nprivate credentials\nAPP_PAIRED\n"
        self.assertEqual(dual.lab.safe_link_phases(raw,unique=False),["APP_PAIRED","APP_PAIRED"])

    def test_real_state_control_owner_disabled_reason_and_enabled(self):
        app="app.gbamaker.game.g1234567890abcdef"
        close=ET.Element("node",{"package":app,"content-desc":"Cerrar Partidas","enabled":"true","clickable":"true"})
        attrs={"package":app,"text":"Guardar rápido\nNo disponible durante Link","class":"android.widget.Button",
               "enabled":"false","clickable":"true"}
        disabled=ET.Element("node",attrs)
        enabled=ET.Element("node",dict(attrs,text="Guardar rápido",enabled="true"))
        unrelated=ET.Element("node",dict(attrs,package="unrelated"))
        self.assertIs(dual.state_control([close,disabled],app,"Guardar rápido",False),disabled)
        self.assertIs(dual.state_control([close,enabled],app,"Guardar rápido",True),enabled)
        self.assertIsNone(dual.state_control([close,enabled],app,"Guardar rápido",False))
        self.assertIsNone(dual.state_control([close,unrelated],app,"Guardar rápido",False))
        self.assertIsNone(dual.state_control([disabled],app,"Guardar rápido",False))

    def test_actual_opt_in_requires_owner_no_host_actions_and_no_listener(self):
        app="app.gbamaker.game.g1234567890abcdef"
        def node(text,**attrs):
            return ET.Element("node",dict({"package":app,"text":text,"enabled":"true","clickable":"true"},**attrs))
        title=node("Link Wi‑Fi experimental")
        allow=node("Activar para este juego")
        self.assertIs(dual.lab.consent_button([title,allow],app,"Activar para este juego"),allow)
        for nodes in ([title,node("Activar para este juego",package="other.app")],
                      [title,allow,node("Crear invitación")], [allow]):
            self.assertIsNone(dual.lab.consent_button(nodes,app,"Activar para este juego"))
        dual.check_link_idle_events(("APP_READY",dual.BLUE,"LAN_CONSENT_SHOWN"))
        dual.check_link_idle_events(("APP_READY",dual.BLUE,"LAN_CONSENT_GRANTED"),allow_consent=True)
        for unsafe in ((),("LAN_CONSENT_GRANTED",),("LAN_CONSENT_SHOWN","HOST_BOUND"),
                       ("TCP_CONNECT_BEGIN",),("ATTEMPT_STARTED",)):
            with self.assertRaises(dual.lab.Fail): dual.check_link_idle_events(unsafe)
        with self.assertRaises(dual.lab.Fail):
            dual.check_link_idle_events(("LAN_CONSENT_GRANTED","HOST_BOUND"),allow_consent=True)

    def test_presence_rows_are_not_legacy_buttons_and_never_cross_window(self):
        app="app.gbamaker.game.g1234567890abcdef"
        def node(text="",cls="android.widget.TextView",**kw):
            return ET.Element("node",dict({"package":app,"text":text,"class":cls,"enabled":"true",
                                         "clickable":"false","bounds":"[1,4][50,24]"},**kw))
        def menu():
            root=node()
            root.extend([node(dual.lab.MENU_TITLE),node("VOLVER","android.widget.Button",clickable="true"),
                         node("DESACTIVAR LINK","android.widget.Button",clickable="true")])
            rows=node(cls="android.widget.ListView")
            root.append(rows)
            for label in dual.lab.NEARBY:rows.append(node(label))
            return root,rows
        root,rows=menu()
        nodes=list(root.iter("node"))
        self.assertTrue(dual.exact_idle_link(nodes,app))
        self.assertIs(dual.lab.link_controls(nodes,app)["Pegar invitación"],rows[-1])
        class Device:
            def __init__(self): self.actions=[]
            def dump(self): return nodes
            def tap(self,*args): self.actions.append(args)
        def immediate(label,probe,_seconds):
            result=probe()
            if result is None:raise dual.lab.Fail(label)
            return result
        d=Device()
        with mock.patch.object(dual.lab,"wait",side_effect=immediate),mock.patch.object(dual,"active_focus",return_value="app-window"):
            dual.click(d,app,"Pegar invitación")
        self.assertEqual(len(d.actions),1)
        with mock.patch.object(dual.lab,"wait",side_effect=immediate),mock.patch.object(dual,"active_focus",return_value="other-window"):
            with self.assertRaises(dual.lab.Fail):dual.click(d,app,"Pegar invitación")
        self.assertEqual(len(d.actions),1)
        for defect in ("foreign","disabled","duplicate","bounds","outside","partial"):
            root,rows=menu()
            target=rows[-1]
            if defect=="foreign":target.set("package","other.app")
            if defect=="disabled":target.set("enabled","false")
            if defect=="duplicate":rows.append(node("Pegar invitación"))
            if defect=="bounds":target.set("bounds","[1,2][1,2]")
            if defect=="outside":rows.remove(target);root.append(target)
            if defect=="partial":rows.remove(rows[0])
            self.assertFalse(dual.exact_idle_link(list(root.iter("node")),app),defect)

    def test_back_requires_known_player_idle_dialog_and_returns_to_game(self):
        app="app.gbamaker.game.g1234567890abcdef"
        def node(label,package=app):
            return ET.Element("node",{"package":package,"text":label,"enabled":"true","clickable":"true"})
        nodes=[node(label) for label in ("Cable Link por red local","Crear invitación","Pegar invitación","Desactivar Link")]
        class Device:
            def __init__(self,nodes): self.nodes=nodes; self.actions=[]
            def dump(self): return self.nodes
            def run(self,*args): self.actions.append(args)
        def immediate(label,probe,_seconds):
            result=probe()
            if result is None: raise dual.lab.Fail(label)
            return result
        samples=((nodes,"game",True),(nodes,"app-window",True),(nodes,"other-window",False),
                 (nodes[1:],"game",False),(nodes[:-1],"game",False),
                 (nodes+[node("Desactivar Link")],"game",False),
                 (nodes+[node("Desconectar")],"game",False),
                 (nodes+[node("foreign menu","external.app")],"game",False))
        for tree,focus,allowed in samples:
            d=Device(tree)
            with patch.object(dual,"active_focus",return_value=focus), patch.object(dual.lab,"wait",side_effect=immediate), \
                 patch.object(dual,"foreground_controls") as controls:
                if allowed:
                    dual.dismiss_idle_link(d,app)
                    self.assertEqual(d.actions,[("shell","input","keyevent","4")])
                    controls.assert_called_once_with(d,app)
                else:
                    with self.assertRaisesRegex(dual.lab.Fail,"idle Cable Link.*focus="):
                        dual.dismiss_idle_link(d,app)
                    self.assertEqual(d.actions,[])
                    controls.assert_not_called()

    def test_task_refocus_requires_existing_exact_player_and_known_different_top(self):
        app="app.gbamaker.game.g1234567890abcdef"
        actual=(f"  * Hist #0: ActivityRecord{{11 u0 {app}/.DirectActivity t9}}\n").encode()
        launcher=b"topResumedActivity=ActivityRecord{22 u0 com.android.launcher3/.Launcher t1}\n"
        current=(f"topResumedActivity=ActivityRecord{{11 u0 {app}/.DirectActivity t9}}\n").encode()
        self.assertTrue(dual.existing_player_not_foreground(launcher+actual,app))
        for snapshot in (None,launcher,actual,current+actual,launcher+current+actual):
            self.assertFalse(dual.existing_player_not_foreground(snapshot,app))
        self.assertEqual(dual.focus_kind(b" mCurrentFocus=Window{feb u0 com.android.launcher3/.Launcher}\n",app),
                         "launcher")
        self.assertEqual(dual.ui_owner([ET.Element("node",{"package":"android"}),ET.Element("node",
                                            {"package":"app.some.private.id"})],app),"android+foreign")

    def test_invite_must_belong_to_exact_wlan_host_and_app(self):
        app="app.gbamaker.game.g1234567890abcdef"
        address="10.0.2.17"
        suffix=":"+"A"*43+":"+"B"*32
        token=f"gbalink1:{address}:4567"+suffix
        def node(text,package=app): return ET.Element("node",{"package":package,"text":text})
        self.assertEqual(dual.invite_from([node(token)],app,address),token)
        for bad in ([node(token,"app.other")],[node(token.replace(address,"10.0.2.2"))],
                    [node(token),node(token.replace("4567","6789"))],
                    [node(token.replace("4567","65536"))]):
            self.assertIsNone(dual.invite_from(bad,app,address))


if __name__=="__main__":
    unittest.main()
