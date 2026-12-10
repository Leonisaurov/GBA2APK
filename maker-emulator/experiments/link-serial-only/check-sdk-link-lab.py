#!/usr/bin/env python3
"""Host-only tests of the Android gate's screenshot, UI, route, and APK fences."""
import hashlib
import importlib.util
from pathlib import Path
from unittest.mock import patch
import socket
import struct
import tempfile
import unittest
import xml.etree.ElementTree as ET
import zipfile
import zlib

here=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location("lab",here/"sdk-link-android.py")
lab=importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)


class Lab(unittest.TestCase):
    def test_png_all_filters(self):
        def chunk(name,buf):
            return struct.pack(">I",len(buf))+name+buf+struct.pack(">I",zlib.crc32(name+buf))
        def generate(filter_code,color=6):
            channels=4 if color==6 else 3
            w,h=24,20
            field=bytearray()
            prev=[0]*(w*channels)
            for y in range(h):
                row=(list((23,213,19,255)) if color==6 else [23,213,19])*w
                field.append(filter_code)
                for j,k in enumerate(row):
                    a=row[j-channels] if j>=channels else 0
                    b=prev[j]; c=prev[j-channels] if j>=channels else 0
                    delta=(0,a,b,(a+b)//2,lab.png.paeth(a,b,c))[filter_code]
                    field.append((k-delta)&255)
                prev=row
            return lab.png.PNG+chunk(b"IHDR",struct.pack(">IIBBBBB",w,h,8,color,0,0,0))+chunk(
                b"IDAT",zlib.compress(field))+chunk(b"IEND",b"")
        for color in (2,6):
            for filt in range(5):
                data=generate(filt,color)
                self.assertEqual(lab.png.sample(data),(24,20,(23,213,19)))
                with self.assertRaises(ValueError): lab.png.sample(data[:-1])
        data=bytearray(generate(0)); data[51]^=1
        with self.assertRaises(ValueError): lab.png.sample(data)

    def test_key_profile_only_changes_disposable_dual_signing_inputs(self):
        module=importlib.util.spec_from_file_location("lab_instrument",here/"instrument-sdk-link-lab.py")
        instrument=importlib.util.module_from_spec(module)
        module.loader.exec_module(instrument)
        source=here/"../../player/src/main/java/com/gitsnup/mgbaandroid/DirectLanKeys.java"
        original=source.read_text()
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)/"DirectLanKeys.java"
            path.write_text(original)
            instrument.allow_probed_dual_key(path)
            result=path.read_text()
            self.assertEqual(result.replace(instrument.DUAL_KEY_DIGESTS,instrument.KEY_DIGESTS),original)
            self.assertIn("KeyProperties.PURPOSE_SIGN|KeyProperties.PURPOSE_VERIFY",result)
            self.assertNotIn("PURPOSE_ENCRYPT",result)
            self.assertNotIn("PURPOSE_DECRYPT",result)
            self.assertIn("DIGEST_NONE",result)
            self.assertIn("ENCRYPTION_PADDING_NONE",result)
            # Unexpected source or reapplication must fail closed.
            with self.assertRaises(SystemExit):
                instrument.allow_probed_dual_key(path)
        self.assertEqual(source.read_text(),original)

    def test_input_exact_and_targeted(self):
        text="gbalink1:10.0.2.2:4242:"+"A"*43+":"+"B"*32
        app="app.gbamaker.game.g0000000000000000"
        field=ET.Element("node",attrib={"package":app,"class":"android.widget.EditText","text":text,
                                        "bounds":"[3,11][9,17]"})
        self.assertIsNotNone(lab.INVITE.fullmatch(text))
        self.assertTrue(lab.same_input([field],app,text))
        self.assertFalse(lab.same_input([field,field],app,text))
        self.assertFalse(lab.same_input([field],app,text[:-1]))
        self.assertFalse(lab.same_input([field],"different.package",text))
        self.assertFalse(lab.same_input([],app,text))
        self.assertEqual(lab.center(field),("6","14"))

    def test_wait_clickable_link_leaf_by_label_or_description(self):
        app="app.gbamaker.game.g0000000000000000"
        for label,desc in (("Link","Cable Link"),("Link",""),("","Cable Link")):
            with self.subTest(label=label,desc=desc):
                button=ET.Element("node",{"package":app,"class":"android.widget.Button",
                                          "text":label,"content-desc":desc,"bounds":"[2,4][22,24]"})
                wrong=ET.Element("node",dict(button.attrib,package="other.package"))
                frames=iter(([wrong],[wrong,button]))
                result=lab.wait("Link not visible",
                                lambda:lab.find_node(next(frames),app,"Cable Link","Link"),1)
                self.assertIs(result,button)
                self.assertEqual(lab.center(result),("12","14"))

    def test_toolbar_retries_after_transient_missing_dump(self):
        app="app.gbamaker.game.g0000000000000000"
        base={"package":app,"class":"android.widget.Button","clickable":"true","enabled":"true",
              "bounds":"[2,4][22,24]"}
        bar=ET.Element("node",dict(base,**{"content-desc":"Menú del juego"}))
        link=ET.Element("node",dict(base,text="Link"))
        class Device:
            frames=iter(([],[bar],[],[bar],[link]))
            taps=[]
            def dump(self): return next(self.frames)
            def tap(self,*xy): self.taps.append(xy)
        device=Device()
        with patch.object(lab.time,"sleep"):
            self.assertIs(lab.open_link_menu(device,app),link)
        self.assertEqual(device.taps,[("12","14"),("12","14")])

    def test_toolbar_is_not_tapped_when_menu_is_already_open(self):
        app="app.gbamaker.game.g0000000000000000"
        base={"package":app,"class":"android.widget.Button","clickable":"true","enabled":"true"}
        bar=ET.Element("node",dict(base,**{"content-desc":"Menú del juego"}))
        close=ET.Element("node",dict(base,**{"content-desc":"Cerrar menú del juego"}))
        link=ET.Element("node",dict(base,**{"content-desc":"Cable Link"}))
        class Device:
            frames=iter(([bar,close],[link,close]))
            def dump(self): return next(self.frames)
            def tap(self,*_): raise AssertionError("menu already open")
        with patch.object(lab.time,"sleep"):
            self.assertIs(lab.open_link_menu(Device(),app),link)

    def test_submit_targets_enabled_clickable_app_positive_button(self):
        app="app.gbamaker.game.g0000000000000000"
        base={"package":app,"text":"Unirme","class":"android.widget.Button",
              "bounds":"[20,24][32,36]","clickable":"true","enabled":"true"}
        disabled=ET.Element("node",dict(base,enabled="false"))
        no_click=ET.Element("node",dict(base,clickable="false"))
        button=ET.Element("node",base)
        self.assertIsNone(lab.find_node([disabled,no_click],app,"Unirme",actionable=True))
        self.assertIs(lab.find_node([disabled,no_click,button],app,"Unirme",actionable=True),button)

    def test_ime_dismissal_only_on_confirmed_api28_state(self):
        # Exact field ordering and same line from AOSP API 28 IMMS.dump().
        shown=(b"  mShowRequested=true mShowExplicitlyRequested=true "
               b"mShowForced=false mInputShown=true\r\n")
        hidden=(b"  mShowRequested=false mShowExplicitlyRequested=false "
                b"mShowForced=false mInputShown=false\r\n")
        self.assertIs(lab.ime_state(b"Current Input Method Manager state:\n"+shown),True)
        self.assertIs(lab.ime_state(hidden+b"  mInFullscreenMode=false\n"),False)
        for dump in (None,b"",b"mInputShown=false",b"private "+shown,shown+hidden,
                     shown.replace(b"mInputShown=true",b"mInputShown=trueBad")):
            self.assertIsNone(lab.ime_state(dump))

    def test_ime_android_15_visibility_block_and_ambiguous_rejection(self):
        # AOSP android-15.0.0_r1 ImeVisibilityStateComputer.dump()
        shown=(b"  mRequestedShowExplicitly=true mShowForced=false\r\n"
               b"  mImeHiddenByDisplayPolicy=false\r\n  mInputShown=true\r\n")
        hidden=(b"  mRequestedShowExplicitly=false mShowForced=false\n"
                b"  mImeHiddenByDisplayPolicy=true\n  mInputShown=false\n")
        legacy=(b"  mShowRequested=true mShowExplicitlyRequested=true "
                b"mShowForced=false mInputShown=true\n")
        self.assertIs(lab.ime_state(shown),True)
        self.assertIs(lab.ime_state(b"system state header\n"+hidden+b"other field\n"),False)
        for invalid in (b"mInputShown=true",shown+shown,shown+hidden,shown+legacy,
                        shown.replace(b"  mInputShown=true",b"    mInputShown=true"),
                        shown.replace(b"mImeHiddenByDisplayPolicy",b"mNotSystemField"),
                        shown.replace(b"mInputShown=true",b"mInputShown=true-extra")):
            self.assertIsNone(lab.ime_state(invalid))

    def test_android_phases_emit_only_allowlisted_whole_lines(self):
        data=(b"SUBMIT\r\nprivate INVITE_PARSED\nWORKER_STARTED\nTLS_VERIFIED private\n"
              b"TLS_VERIFIED\nSUBMIT\n")
        self.assertEqual(lab.safe_link_phases(data),["SUBMIT","WORKER_STARTED","TLS_VERIFIED"])
        self.assertEqual(lab.safe_link_phases(None),[])
        self.assertEqual(lab.safe_link_phases(b"HOST_TLS_BEGIN\nHOST_FAILURE_KEY\n"
                         b"GUEST_FAILURE_cert-date-private\nGUEST_FAILURE_CERT sentinel\nGUEST_TRUST_CHECK\n"),
                         ["HOST_TLS_BEGIN","HOST_FAILURE_KEY","GUEST_TRUST_CHECK"])

    def test_route_probe_is_bounded_and_separate(self):
        class Shell:
            def run(self,*args,**kwargs):
                if args[:-1]!=("shell","toybox","nc","-w","4","10.0.2.2"):
                    raise AssertionError("probe exposed anything besides SDK alias")
                with socket.create_connection(("127.0.0.1",int(args[-1])),timeout=2) as sock:
                    return sock.recv(128)
        lab.route_probe(Shell())

    def test_apk_gate(self):
        with tempfile.TemporaryDirectory() as d:
            d=Path(d)
            # Intentionally not an actual ROM/APK; this tests only provenance matching.
            game=b"exact fixture test bytes"
            (d/"link-a-role1.gba").write_bytes(game)
            package="app.gbamaker.game.g"+hashlib.sha256(game).hexdigest()[:16]
            component=package+"/com.gitsnup.mgbaandroid.DirectActivity"
            (d/"component.txt").write_text(component)
            def built(payload,unwanted=""):
                with zipfile.ZipFile(d/"fixture.apk","w") as out:
                    out.writestr("assets/game.gba",payload)
                    if unwanted: out.writestr(unwanted,b"unwanted")
            built(game)
            self.assertEqual(lab.apk_gate(d/"fixture.apk",d/"component.txt",d),(package,component))
            for payload,extra in ((game+b"x",""),(game,"assets/another.gba"),(game,"assets/save.sav"),(game,"assets/leak.p12")):
                built(payload,extra)
                with self.assertRaises(lab.Fail): lab.apk_gate(d/"fixture.apk",d/"component.txt",d)


if __name__=="__main__":
    unittest.main()
