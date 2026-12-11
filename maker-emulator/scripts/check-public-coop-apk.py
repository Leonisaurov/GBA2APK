#!/usr/bin/env python3
"""Original data only: test the public Maker package-separation verifier."""
import importlib.util
import io
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
import zipfile

spec=importlib.util.spec_from_file_location("gate",Path(__file__).with_name("verify-public-coop-apk.py"))
gate=importlib.util.module_from_spec(spec)
spec.loader.exec_module(gate)
TYPE="Lcom/example/SyntheticCoop;"


def zip_bytes(entries):
    io_buffer=io.BytesIO()
    with zipfile.ZipFile(io_buffer,"w",zipfile.ZIP_DEFLATED) as z:
        for name,value in entries:z.writestr(name,value)
    return io_buffer.getvalue()


def dex(definition=True):
    # Minimal table fixture, deliberately not loadable Android code.
    # Type index 0 contains TYPE and is referenced even in the negative.
    real=TYPE.encode("ascii")
    aux=b"Lcom/example/Unrelated;"
    head=bytearray(160)
    head[:8]=b"dex\n035\0"
    for offset,value in {32:len(head)+len(real)+len(aux)+4,36:112,40:0x12345678,
                         56:2,60:112,64:2,68:120,96:1,100:128,
                         112:160,116:162+len(real),120:0,124:1,128:int(not definition)}.items():
        struct.pack_into("<I",head,offset,value)
    return bytes(head)+bytes([len(real)])+real+b"\0"+bytes([len(aux)])+aux+b"\0"


def elf(machine):
    header=bytearray(64)
    header[:6]=b"\x7fELF\x02\x01"
    struct.pack_into("<H",header,18,machine)
    return bytes(header)


def cart_header():
    head=bytearray(192)
    head[3]=0xea
    head[0xb2]=0x96
    head[0xbd]=(-sum(head[0xa0:0xbd])-0x19)&0xff
    return bytes(head)


class Gate(unittest.TestCase):
    def player(self,mode="good",extra=()):
        return [("classes.dex",dex(mode!="class_ref")),
                ("lib/arm64-v8a/libmain.so",elf(183)),
                *(([("lib/x86_64/libmain.so",elf(183 if mode=="wrong_arch" else 62))]) if mode!="missing_arch" else []),
                *extra]

    def test_positive_and_class_reference_negative(self):
        self.assertTrue(gate.dex_defines(dex(),TYPE))
        self.assertFalse(gate.dex_defines(dex(False),TYPE))
        self.assertFalse(gate.dex_defines(dex()[:-1],TYPE))
        self.assertFalse(gate.dex_defines(dex(),TYPE.lower()))
        for mode in ("good","class_ref","wrong_arch","missing_arch"):
            z=io.BytesIO(zip_bytes([(gate.TEMPLATE,zip_bytes(self.player(mode)))]))
            if mode=="good":self.assertTrue(gate.artifacts(z,TYPE))
            else:
                with self.assertRaises(ValueError):gate.artifacts(z,TYPE)

    def test_payload_denied_both_level_and_disguise(self):
        additions=(("assets/me.gba",b"x"),("assets/game.bps",b"x"),(gate.PROFILE,b"x"),
                   ("assets/something",b"BPS1test"),("assets/something",cart_header()),
                   ("Assets/COOP-Profile.v1",b"not-a-profile"),("assets/extra.apk",b"x"),
                   ("assets/battle-import-lab/v1.policy",b"placeholder"), ("assets/PRIVATE-BATTLE.CAP",b"x"))
        for name,content in additions:
            for nested in (True,False):
                extra=[(name,content)]
                player=self.player(extra=extra if nested else ())
                apk=io.BytesIO(zip_bytes([(gate.TEMPLATE,zip_bytes(player)),*([] if nested else extra)]))
                with self.subTest(name=name,nested=nested),self.assertRaises(ValueError):
                    gate.artifacts(apk,TYPE)

    def test_duplicate_or_noncanonical_path_fails(self):
        for entries in ([("assets/x",b"x"),("ASSETS/X",b"y")],[("assets/../coop-profile.v1",b"x")]):
            with zipfile.ZipFile(io.BytesIO(zip_bytes(entries))) as apk:
                with self.assertRaises(ValueError):gate.inventory(apk,"maker")

    def test_cert_and_badging(self):
        apk=Path("synthetic.apk")
        cert="a"*64
        signature="Verified using v2 scheme (APK Signature Scheme v2): true\nSigner #1 certificate SHA-256 digest: "+cert+"\n"
        metadata=f"package: name='{gate.MAKER}' versionCode='42' versionName='0.4.2'\n"
        def check(info,report,expected=cert):
            with patch.object(gate,"command",side_effect=(info,report)):
                return gate.signed(apk,gate.MAKER,expected,"mock-aapt","mock-sign")
        self.assertEqual(check(metadata,signature),("42","0.4.2"))
        for info,report,expected in ((metadata.replace(gate.MAKER,gate.PLAYER),signature,cert),
                                     (metadata,signature,"b"*64),(metadata,signature.replace("true","false"),cert),
                                     (metadata,signature+signature,cert)):
            with self.assertRaises(ValueError):check(info,report,expected)


if __name__=="__main__":
    unittest.main()
