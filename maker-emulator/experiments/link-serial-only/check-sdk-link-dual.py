#!/usr/bin/env python3
import importlib.util
from pathlib import Path
import unittest
import xml.etree.ElementTree as ET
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
