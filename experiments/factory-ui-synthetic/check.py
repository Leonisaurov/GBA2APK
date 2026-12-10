#!/usr/bin/env python3
"""Stateful synthetic control tests; no adb server or Android runtime contacted."""
from contextlib import redirect_stdout
import io
import hashlib
import sys
from pathlib import Path
import tempfile
from unittest.mock import patch
import xml.etree.ElementTree as ET
import zipfile

sys.dont_write_bytecode=True
import drive as d

ROM=b"mock repository homebrew"
DIGEST=hashlib.sha256(ROM).hexdigest()[:16]
CHILD="com.gba2apk.install.g"+DIGEST
DOC="com.android.documentsui"
BUTTON="android.widget.Button"
TEXT="android.widget.TextView"
EDIT="android.widget.EditText"
CHECK="android.widget.CheckBox"

def node(tree,pkg,text,y,klass=TEXT,**attrs):
    return ET.SubElement(tree,"node",package=pkg,text=text,
        attrib={"class":klass,"bounds":f"[0,{y}][200,{y+30}]",
                "clickable":str(klass==BUTTON).lower(),"enabled":"true",**attrs})

class Mock:
    def __init__(self,case):
        self.case=case;self.stage="cold";self.events=[];self.polls=0
    def xml(self):
        tree=ET.Element("hierarchy")
        if self.stage in ("factory","demo","built","exported"):
            node(tree,d.FACTORY,d.PROFILE if self.case!="profile" else "Perfil: ajeno",10)
            node(tree,d.FACTORY,d.MODE_CONTROL,50,CHECK,
                 checked="false" if self.case=="attached" else "true")
            if self.stage!="factory":node(tree,d.FACTORY,d.ROM_SELECTED,100)
            node(tree,d.FACTORY,d.ROM_CONTROL,150,BUTTON)
            node(tree,d.FACTORY,d.GENERATE,200,BUTTON)
            node(tree,d.FACTORY,d.EXPORT,250,BUTTON)
            if self.stage=="built":
                pkg=CHILD if self.case!="wrong-status" else CHILD+"00"
                node(tree,d.FACTORY,f"APK firmado: {pkg}\nPulsa Guardar APK para exportarlo.",305)
            if self.stage=="exported":
                node(tree,d.FACTORY,"APK exportado. Puedes abrirlo desde Archivos para instalarlo.",305)
        elif self.stage in ("picker","downloads","drawer"):
            self.require_expected_picker(tree)
        return ET.tostring(tree,encoding="unicode")
    def require_expected_picker(self,tree):
        pkg=DOC if self.case!="foreign-picker" else "com.android.packageinstaller"
        if self.stage=="picker":
            drawer_attrs={"resource-id":DOC+":id/root_navigation",
                          "content-desc":"Show roots","clickable":"true"}
            self.polls+=1
            if self.case=="picker-loading" and self.polls<=2:
                node(tree,d.FACTORY,"stale hierarchy",50)
            else:
                if self.case=="missing-drawer":
                    drawer_attrs["content-desc"]="MUST_NOT_LOG_THIS_DYNAMIC_DESCRIPTION"
                node(tree,pkg,"MUST_NOT_LOG_FILENAME.apk",100,"android.widget.ImageButton",**drawer_attrs)
                if self.case=="ambiguous-drawer":
                    node(tree,pkg,"",200,"android.widget.ImageButton",**drawer_attrs)
                if self.case=="drawer-overlay":
                    node(tree,"com.android.packageinstaller","Do not approve",300,BUTTON)
        elif self.stage=="drawer":
            node(tree,pkg,"Downloads",10,**{"resource-id":"android:id/title"})
            files=node(tree,pkg,"",300,"android.widget.ListView",
                       **{"resource-id":DOC+":id/dir_list"})
            node(files,pkg,"Downloads",350,BUTTON,**{"resource-id":"android:id/title"})
            roots=node(tree,pkg,"",100,"android.widget.ListView",
                       **{"resource-id":DOC+":id/"+("wrong_list" if self.case=="wrong-roots-list" else "roots_list")})
            row=node(roots,pkg,"",150,"com.android.documentsui.sidebar.RootItemView",
                     clickable="false" if self.case=="inert-root" else "true")
            node(row,pkg,"Downloads",155,**{"resource-id":"android:id/title"})
            if self.case=="duplicate-title":
                node(row,pkg,"Downloads",158,**{"resource-id":"android:id/title"})
            if self.case=="ambiguous-root":
                other=node(roots,pkg,"",180,"com.android.documentsui.sidebar.RootItemView",clickable="true")
                node(other,pkg,"Downloads",185,**{"resource-id":"android:id/title"})
            if self.case=="drawer-late-overlay":
                node(tree,"com.android.packageinstaller","MUST_NOT_LOG_PROMPT",450,BUTTON)
        elif self.stage=="downloads":
            node(tree,pkg,"Downloads",10)
            node(tree,pkg,d.TITLE if self.case!="wrong-filename" else "something.apk",100,EDIT)
            node(tree,pkg,"SAVE",200,BUTTON,**{"resource-id":"android:id/button1"})
    def adb(self,*args,seconds=12,stdout_only=False):
        args=list(args)
        if args==["emu","avd","name"]: return ("some-other-avd" if self.case=="other-avd" else d.AVD)+"\nOK\n"
        if args==["shell","getprop","sys.boot_completed"]: return "1\n"
        if args[:4]==["shell","pm","list","packages"]:
            return "package:"+CHILD+"\n" if self.case=="occupied" and args[-1]==CHILD else ""
        if args[:2]==["shell","test"]:
            if self.case=="existing-export" and args[2]=="!":raise d.Refusal("existing export")
            return ""
        if args[:3] in (["shell","input","keyevent"],["shell","wm","dismiss-keyguard"]):return ""
        if args[0]=="install":
            assert args[1].name=="factory.apk" and stdout_only
            self.events.append("install-factory")
            if self.case=="no-install-success": return "NOTE: Success expected but not supplied"
            if self.case=="install-contradiction": return "Failure [verification pending]\r\nSuccess\r\n"
            return "Performing Streamed Install\r\nSuccess\r\n"
        if args==["shell","pm","path",d.FACTORY]:
            return "" if self.case=="no-pm-path" else "package:/data/app/RuY/com.gba2apk.factory-i2/base.apk\n"
        if args[:3]==["shell","am","start"]:
            assert args[-1]==d.FACTORY_COMPONENT
            self.stage="factory";self.events.append("open-factory")
            return "Status: ok\n"
        if args[:3]==["shell","pidof","-s"]:return "20\n"
        if args[:3]==["shell","dumpsys","activity"]:return "topResumedActivity: "+d.FACTORY_COMPONENT
        if args[:3]==["shell","uiautomator","dump"]:return ""
        if args[:2]==["exec-out","cat"]:return self.xml()
        if args[:3]==["shell","input","tap"]:
            action=(self.stage,int(args[-1]))
            phases={
                ("factory",165):("demo","choose-embedded"),
                ("demo",215):("built","generate"),
                ("built",265):("picker","open-saf"),
                ("picker",115):("drawer","roots"),
                ("drawer",165):("downloads","select-downloads"),
                ("downloads",215):("exported","save")}
            self.stage,event=phases[action];self.events.append(event)
            return ""
        if args[0]=="pull":
            assert self.stage=="exported" and args[1]==d.DOWNLOAD
            args[2].write_bytes(b"mock child")
            self.events.append("pull-export");return ""
        raise AssertionError(args)
    def host(self,*args,seconds=20):
        if args[0]=="node":args[2].write_bytes(ROM);return ""
        if args[0].name=="aapt2":
            pkg=d.FACTORY if args[-1].name=="factory.apk" else CHILD
            if pkg==CHILD and self.case=="wrong-payload-package": pkg+="-other"
            return "package: name='"+pkg+"' versionCode='1'\n"
        if args[0].name=="apksigner":
            if args[-1].name=="child.apk" and self.case=="bad-signature": raise d.Refusal("bad signature")
            return ""
        raise AssertionError(args)
    def run(self,*args,seconds=20,stdout_only=False):
        if args[0]=="python3":
            assert args[1].name=="check-detached-payload.py" and args[-1]=="--synthetic"
            if self.case=="rom-in-child":raise d.Refusal("ROM in supposedly detached child")
            self.events.append("verify-detached")
            return ""
        return self.host(*args,seconds=seconds)
    def launch(self,args,**kwargs):
        assert args[0]=="bash" and args[1].endswith("/android-emulator-smoke.sh")
        workspace=Path(args[2])
        assert (workspace/"child.apk").read_bytes()==b"mock child"
        assert (workspace/"fixture-id").read_text().strip()==DIGEST
        assert not (workspace/"known-synthetic.gba").exists()
        self.events.append("launch-validated-child")

def check(case):
    with tempfile.TemporaryDirectory() as tmp:
        work=Path(tmp);m=Mock(case)
        (work/"fixture-id").write_text(DIGEST)
        # A host-built child must never be passed to the existing smoke.
        (work/"child.apk").write_bytes(b"host-built differs from UI output")
        with zipfile.ZipFile(work/"factory.apk","w") as z:
            z.writestr("assets/demo.gba",ROM if case!="wrong-demo" else b"unknown demo")
        with (patch.object(d,"adb",m.adb),patch.object(d,"run",m.run),
              patch.object(d.subprocess,"run",m.launch),patch.object(d.time,"sleep",lambda _:None),
              redirect_stdout(io.StringIO())):
            try:
                d.drive(work,Path("/tmp/tools"))
                assert case in ("valid","picker-loading","duplicate-title"),"unexpected pass "+case
            except d.Refusal as exc:
                assert case not in ("valid","picker-loading","duplicate-title")
                if case in ("missing-drawer","ambiguous-drawer"):
                    assert "picker root drawer" in str(exc) and "root_navigation" in str(exc)
                    assert "MUST_NOT_LOG" not in str(exc)
                if case in {"ambiguous-root","wrong-roots-list","inert-root","drawer-late-overlay"}:
                    assert "Downloads root" in str(exc) and "android:id/title" in str(exc)
                    assert "MUST_NOT_LOG" not in str(exc) and "Descargas" not in str(exc)
                    assert m.events[-1]=="roots"
        if case in ("valid","picker-loading","duplicate-title"):
            assert m.events==["install-factory","open-factory","choose-embedded","generate","open-saf",
                "roots","select-downloads","save","pull-export","verify-detached","launch-validated-child"]
        else:
            assert "launch-validated-child" not in m.events
            if case in {"other-avd","wrong-demo","occupied","existing-export"}:
                assert not m.events
            if case in {"no-install-success","install-contradiction","no-pm-path"}:
                assert m.events==["install-factory"]
            if case in {"profile","attached"}:assert "generate" not in m.events
            if case in {"wrong-status","foreign-picker","ambiguous-root","wrong-filename",
                        "missing-drawer","ambiguous-drawer","drawer-overlay"}:
                assert "save" not in m.events
            if case in {"missing-drawer","ambiguous-drawer","foreign-picker","drawer-overlay"}:
                assert "roots" not in m.events
            if case=="missing-drawer":assert m.polls==4
            if case=="ambiguous-drawer":assert m.polls==1

if __name__=="__main__":
    for v in ["valid","picker-loading","missing-drawer","ambiguous-drawer","drawer-overlay","other-avd","wrong-demo","occupied","existing-export",
              "no-install-success","install-contradiction","no-pm-path","profile","attached",
              "wrong-status","foreign-picker","ambiguous-root","wrong-filename",
              "duplicate-title","wrong-roots-list","inert-root","drawer-late-overlay",
              "wrong-payload-package","bad-signature","rom-in-child"]:
        check(v)
    print("PASS modeled UI/SAF lifecycle, delayed picker, and 22 fail-closed controls; no real AVD")
