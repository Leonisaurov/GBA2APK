#!/usr/bin/env python3
"""Host-only tests for the disposable Maker UI observer."""
import importlib.util
from pathlib import Path
import subprocess
import sys
from unittest.mock import patch
import xml.etree.ElementTree as ET

sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("maker_smoke", Path(__file__).with_name("smoke-maker.py"))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)

def node(owner, **kwargs):
    return ET.Element("node", {"package":owner, "enabled":"true", "clickable":"true",
                             "bounds":"[0,0][20,20]", **kwargs})

def check_raises(klass, callback):
    try:
        callback()
    except klass:
        return
    raise AssertionError(f"{klass.__name__} expected")

paths=[]
commands=[]
xml='<hierarchy><node package="app.gbamaker.maker" enabled="true" /></hierarchy>'
def observer(*args, **kwargs):
    commands.append((args,kwargs))
    if args[1:4]==("uiautomator","dump","--compressed"):
        paths.append(args[-1])
        return ""
    if args[:2]==("exec-out","cat"):
        if len(paths)==1: return xml
        raise RuntimeError("no XML written despite successful dump")
    if args[1:3]==("rm","-f"): return ""
    raise AssertionError(args)

with patch.object(m,"adb",side_effect=observer):
    assert m.nodes()[0].attrib["package"]==m.MAKER
    check_raises(RuntimeError,m.nodes)
assert paths[0]!=paths[1] and all(p.startswith("/data/local/tmp/gbamaker-smoke-") for p in paths)
assert [a[-1] for a,k in commands if a[1:3]==("rm","-f")]==paths
assert all(0<k["timeout"]<=9 for _,k in commands)
with patch.object(m,"adb",side_effect=("",'<hierarchy/>',"")):
    check_raises(ET.ParseError,m.nodes)
with patch.object(m,"adb",side_effect=(subprocess.TimeoutExpired("uiautomator",9),"")) as adb:
    check_raises(subprocess.TimeoutExpired,m.nodes)
    assert not any(c.args[0]=="exec-out" for c in adb.call_args_list)

text="Elegir ROM .gba"
with patch.object(m,"nodes",return_value=[node("not.Maker",text=text),node(m.MAKER,text=text,enabled="false")]):
    assert m.locate(m.exact(text)) is None
with patch.object(m,"nodes",return_value=[node(m.MAKER,text=text)]):
    assert m.locate(m.exact(text))==("10","10")
with patch.object(m,"nodes",return_value=[node(m.MAKER,text="Downloads"),node(m.DOCUMENTS[0],**{
    "text":"Downloads","resource-id":"com.android.documentsui:id/toolbar_title"}),
    node(m.DOCUMENTS[0],**{"content-desc":"Show roots"})]),patch.object(m,"adb") as adb,patch.object(m,"tap") as row:
    m.downloads()
    assert adb.call_count==1 and row.call_count==1
    pred=row.call_args.args[0]
    assert pred(node(m.DOCUMENTS[1],text="Downloads").attrib)
    assert not pred(node(m.MAKER,text="Downloads").attrib)
    assert not pred(node(m.DOCUMENTS[0],**{"text":"Downloads","resource-id":"com.android.documentsui:id/toolbar_title"}).attrib)

wait=node("android",**{"resource-id":"android:id/aerr_wait"})
for label,expected in (("Application Not Responding: com.android.systemui","SystemUI not responding"),
                      ("Application Not Responding: com.android.systemui.other","other"),
                      ("Application Not Responding: app.gbamaker.maker","other"),
                      ("app.gbamaker.maker/.MakerActivity","Maker"),
                      ("com.android.documentsui/.files.FilesActivity","DocumentsUI")):
    with patch.object(m,"adb",return_value=f"  mCurrentFocus=Window{{213d1 u0 {label}}}\n"):
        assert m.current_focus()==expected
with patch.object(m,"focus_diagnostic",return_value="other"),patch.object(m,"adb") as adb:
    m.wait_on_systemui([wait])
    assert not adb.called
with patch.object(m,"focus_diagnostic",return_value="SystemUI not responding"),patch.object(m,"adb") as adb, \
     patch.object(m.time,"monotonic",side_effect=[0,0,1,2,4]):
    m.wait_on_systemui([node("android",**{"resource-id":"android:id/aerr_close"})])
    m.wait_on_systemui([wait])
    m.wait_on_systemui([wait])
    m.wait_on_systemui([wait])
    m.wait_on_systemui([wait])
    assert adb.call_count==2 and m._systemui_waits==2
print("PASS Maker host UI observer: private fresh snapshots, genuine scoped controls, bounded exact SystemUI recovery")
