#!/usr/bin/env python3
"""Disposable standard AOSP35 preflight. No package/window interventions or raw output."""
import argparse
from pathlib import Path
import re
import tempfile
import time
import xml.etree.ElementTree as ET

API="35"
ABI="x86_64"
TAG="default"
PACKAGE=f"system-images;android-{API};{TAG};{ABI}"
EXPECTED={"AndroidVersion.ApiLevel":API,"SystemImage.Abi":ABI,"SystemImage.TagId":TAG}
OS_APP="com.android.launcher3"
COMPONENT=re.compile(rb"([A-Za-z0-9_.]+)/([A-Za-z0-9_.]+)")
FOCUS_FIELD=re.compile(rb"^mCurrentFocus[ \t]*=[ \t]*(.*)$")
FOCUSED_WINDOW=re.compile(rb"Window\{[^\r\n{}]*? u0 ([^\r\n{}]+)\}")


def package_ok(sdk):
    root=sdk/"system-images"/f"android-{API}"/TAG/ABI
    try:
        if (root/"system.img").stat().st_size<=0:return False
        props={}
        for line in (root/"source.properties").read_text(encoding="utf-8").splitlines():
            key,_,value=line.partition("=")
            if key in EXPECTED:
                if key in props:return False
                props[key]=value
        if props!=EXPECTED:return False
        xml=ET.parse(root/"package.xml").getroot()
        local=[n for n in xml.iter() if n.tag.rsplit("}",1)[-1]=="localPackage"]
        return len(local)==1 and local[0].get("path")==PACKAGE
    except (OSError,ET.ParseError,UnicodeError):
        return False


def normalized(raw):
    m=COMPONENT.fullmatch(raw)
    if m is None:return None
    pkg,cls=m.groups()
    return (pkg,pkg+cls if cls.startswith(b".") else cls)


def home_component(raw):
    outputs={value for line in (raw or b"").splitlines() if (value:=normalized(line.strip())) is not None}
    if len(outputs)!=1:return None
    value=outputs.pop()
    # Standard AOSP launcher only; don't accept an intent resolver, setup
    # wizard, or a custom installed home resolving its own intent.
    return value if value[0]==OS_APP.encode() else None


def focus_evidence(raw):
    """Collect exact non-null WM fields for one view. Ignore unset displays."""
    signatures=set()
    invalid=False
    for line in (raw or b"").splitlines():
        field=FOCUS_FIELD.fullmatch(line.strip())
        if field is None or field[1]==b"null":continue
        window=FOCUSED_WINDOW.fullmatch(field[1])
        if window is None:
            invalid=True
            continue
        name=window[1].strip()
        if not name:
            invalid=True
            continue
        # WM may print short or qualified class names in different views.
        # Preserve an unknown owner's exact identity in memory only.
        identity=normalized(name)
        signatures.add(("component",identity) if identity is not None else ("other",name))
    return signatures,invalid


def reconcile_focus(views):
    seen=set()
    invalid=False
    for view in views:
        signatures,bad=focus_evidence(view)
        seen.update(signatures)
        invalid|=bad
    if len(seen)>1:return "focus-ambiguous",None
    if invalid:return "focus-unverifiable",None
    if not seen:return "focus-absent",None
    return "exact",seen.pop()


def classify(boot,api,abi,user,packages,nsd,home,windows):
    if (boot or b"").strip()!=b"1":return "boot-not-complete"
    if (api or b"").strip()!=API.encode() or (abi or b"").strip()!=ABI.encode():
        return "guest-api-or-abi-unverified"
    if (user or b"").strip()!=b"RUNNING_UNLOCKED":return "user-not-unlocked"
    installed={m[1] for row in (packages or b"").splitlines()
               if (m:=re.fullmatch(rb"package:([A-Za-z0-9_.]+)",row.strip())) is not None}
    if b"android" not in installed:return "pm-not-ready"
    if installed & {b"com.google.android.gms",b"com.android.vending"}:return "not-aosp-standard"
    if (nsd or b"").strip()!=b"Service servicediscovery: found":return "nsd-binder-not-ready"
    expected=home_component(home)
    if expected is None:return "standard-launcher-unresolved"
    reason,focus=reconcile_focus(windows)
    if focus is None:return reason
    kind,owner=focus
    if kind=="other" and owner.startswith(b"Application Not Responding:"):return "foreign-anr"
    if kind=="other" and owner.startswith(b"Application Error:"):return "foreign-app-error"
    if kind!="component" or owner!=expected:return "home-not-foreground"
    return "ready"


def snapshot(device):
    def run(*args):return device.run("shell",*args,seconds=5,optional=True)
    return classify(
        run("getprop","sys.boot_completed"),run("getprop","ro.build.version.sdk"),
        run("getprop","ro.product.cpu.abi"),run("am","get-started-user-state","0"),
        run("cmd","package","list","packages","--user","0"),run("service","check","servicediscovery"),
        run("cmd","package","resolve-activity","--brief","--user","0","-a","android.intent.action.MAIN","-c","android.intent.category.HOME"),
        # Match the general diagnostic's three supported WM views; collect
        # all three rather than stop at the first usable one, so another
        # conflicting window cannot accidentally authorize an install.
        tuple(run("dumpsys","window",*section) for section in (("windows",),("displays",),())))


def wait_ready(device,role,seconds=95,*,clock=time.monotonic,pause=time.sleep,read=snapshot):
    deadline=clock()+seconds
    state="not-probed";prior="not-probed"
    while clock()<deadline:
        state=read(device)
        if state==prior=="ready":return
        prior=state
        pause(2)
    raise RuntimeError(f"AOSP preflight role {role}: {state}; no APK installed, no window touched")


def self_test():
    with tempfile.TemporaryDirectory() as temp:
        sdk=Path(temp)
        root=sdk/"system-images"/"android-35"/"default"/"x86_64"
        assert not package_ok(sdk)
        root.mkdir(parents=True)
        (root/"system.img").write_bytes(b"synthetic-metadata-case")
        props=root/"source.properties"
        props.write_text("\n".join(f"{k}={v}" for k,v in EXPECTED.items()))
        xml=root/"package.xml"
        xml.write_text(f'<repo xmlns="urn:fake"><localPackage path="{PACKAGE}"/></repo>')
        assert package_ok(sdk)
        for key,w in EXPECTED.items():
            old=props.read_text();props.write_text(old.replace(key+"="+w,key+"=wrong"))
            assert not package_ok(sdk);props.write_text(old)
        xml.write_text(f'<repo><localPackage path="{PACKAGE.replace("default","google_apis")}"/></repo>')
        assert not package_ok(sdk)
        xml.write_text(f'<repo><localPackage path="{PACKAGE}"/></repo>')
        props.write_text(props.read_text()+"\nSystemImage.TagId=default")
        assert not package_ok(sdk)
    home=b"priority=0 preferredOrder=0\ncom.android.launcher3/.Launcher"
    focus=b"  mCurrentFocus=Window{aa88 u0 com.android.launcher3/com.android.launcher3.Launcher}\n"
    good=(b"1",b"35",b"x86_64",b"RUNNING_UNLOCKED",b"package:android\npackage:com.android.launcher3",
          b"Service servicediscovery: found",home,(focus,))
    assert classify(*good)=="ready"
    for i,wrong,reason in (
        (0,b"0","boot-not-complete"),(1,b"34","guest-api-or-abi-unverified"),
        (2,b"arm64-v8a","guest-api-or-abi-unverified"),(3,b"RUNNING_LOCKED","user-not-unlocked"),
        (4,b"package:android\npackage:com.google.android.gms","not-aosp-standard"),
        (4,b"package:android\npackage:com.android.vending","not-aosp-standard"),
        (4,b"error","pm-not-ready"),(5,b"Service servicediscovery: not found","nsd-binder-not-ready"),
        (6,b"android/.ResolverActivity","standard-launcher-unresolved"),(6,None,"standard-launcher-unresolved"),
        (7,(b" mCurrentFocus=Window{aa88 u0 Application Not Responding: other.private}\n",),"foreign-anr"),
        (7,(b" mCurrentFocus=Window{aa88 u0 Application Error: other.private}\n",),"foreign-app-error"),
        (7,(b" mCurrentFocus=Window{bb88 u0 android/.Other}\n",),"home-not-foreground")):
        state=list(good);state[i]=wrong
        assert classify(*state)==reason,(i,reason,classify(*state))
    missing=b"Window manager dump without a current focus field"
    null=b"  mCurrentFocus=null\n"
    short=b"  mCurrentFocus=Window{bb88 u0 com.android.launcher3/.Launcher}\n"
    other=b"  mCurrentFocus=Window{aa88 u0 android/.Other}\n"
    error=b"  mCurrentFocus=Window{aa88 u0 Application Not Responding: private subject}\n"
    garbled=b"  mCurrentFocus=unexpected-format\n"
    wrong_user=b"  mCurrentFocus=Window{bb88 u10 com.android.launcher3/.Launcher}\n"
    # windows absent, displays/global have exact HOME (reproduces the
    # observed generic diagnostic/full source divergence without assuming
    # which source held the actual value).
    for views,reason in (
        ((missing,focus,null),"ready"),((None,null,focus),"ready"),
        ((focus,short,null),"ready"),((missing,None,null),"focus-absent"),
        ((focus,short,other),"focus-ambiguous"),((focus,error,focus),"focus-ambiguous"),
        ((focus+other,missing,null),"focus-ambiguous"),((error,missing,error),"foreign-anr"),
        ((garbled,short,None),"focus-unverifiable"),((wrong_user,focus,None),"focus-unverifiable"),
        ((short,other,short),"focus-ambiguous")):
        assert classify(*good[:-1],views)==reason,(views,reason)
    ticks=[0];probes=[]
    seq=iter(("boot-not-complete","ready","foreign-anr","ready","ready"))
    def read(_):
        val=next(seq);probes.append(val);return val
    def pause(dt):ticks[0]+=dt
    wait_ready(None,0,10,clock=lambda:ticks[0],pause=pause,read=read)
    assert len(probes)==5
    ticks[0]=0
    try:wait_ready(None,1,5,clock=lambda:ticks[0],pause=pause,read=lambda _:"foreign-anr")
    except RuntimeError as e:assert str(e)=="AOSP preflight role 1: foreign-anr; no APK installed, no window touched"
    else:raise AssertionError("persistent foreign error passed")
    print("PASS exact standard AOSP image metadata and safe guest readiness gates (PM, NSD, user, focus)")


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--sdk",type=Path)
    p.add_argument("--self-test",action="store_true")
    arg=p.parse_args()
    if arg.self_test:self_test()
    elif arg.sdk is not None:
        if not package_ok(arg.sdk):
            p.exit(78,"FAIL isolated SDK: exact standard AOSP Android 35 x86_64 package absent or mismatched\n")
        print("PASS isolated SDK: exact system-images;android-35;default;x86_64 verified")
    else:p.error("--sdk or --self-test required")
