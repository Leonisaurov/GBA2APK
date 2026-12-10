#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import unittest
import xml.etree.ElementTree as ET
from unittest.mock import patch
spec=importlib.util.spec_from_file_location("dual",Path(__file__).with_name("sdk-link-dual.py"))
dual=importlib.util.module_from_spec(spec)
spec.loader.exec_module(dual)


class Dual(unittest.TestCase):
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
