#!/usr/bin/env python3
"""Verify two Android APKs on direct shared virtual Wi-Fi; no port forwarding."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import importlib.util
import ipaddress
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import zipfile

spec=importlib.util.spec_from_file_location("lab",Path(__file__).with_name("sdk-link-android.py"))
lab=importlib.util.module_from_spec(spec)
spec.loader.exec_module(lab)
ROUTE=ipaddress.IPv4Network("10.0.2.0/24")
WIFI_SSID=b"AndroidWifi"


def wifi_status(raw,ssid=WIFI_SSID):
    lines={line.strip() for line in (raw or b"").splitlines()}
    enabled=b"Wifi is enabled" in lines
    associated=(b"Wifi is connected to "+ssid in lines or
                b'Wifi is connected to "'+ssid+b'"' in lines)
    return enabled, enabled and associated


def provision_wifi(device,role):
    def snapshot():
        return wifi_status(device.run("shell","cmd","wifi","status",seconds=5,optional=True))
    device.run("shell","svc","wifi","enable",seconds=7)
    lab.wait(f"shared_wifi_enabled: role {role} did not enable Wi-Fi",
             lambda:True if snapshot()[0] else None,24)
    if not snapshot()[1]:
        # Explicitly request the official emulator AP exactly once; this is
        # neither a fabricated IP nor an adb redirect.
        reply=device.run("shell","cmd","wifi","connect-network",WIFI_SSID.decode("ascii"),"open",
                         seconds=8,optional=True)
        if reply is None:
            raise lab.Fail(f"shared_wifi_associate: role {role} shell connect command unavailable")
    lab.wait(f"shared_wifi_associate: role {role} did not join AndroidWifi",
             lambda:True if snapshot()[1] else None,36)
    lab.step(f"PASS shared_wifi_associate: role {role} joined AndroidWifi")
    def dhcp():
        raw=device.run("shell","ip","-o","-4","addr","show","dev","wlan0",seconds=5,optional=True)
        if raw is None:
            return None
        try:
            return wifi_ip(raw)
        except lab.Fail:
            return None
    result=lab.wait(f"shared_wifi_dhcp: role {role} associated but did not obtain one usable WLAN IPv4",
                    dhcp,45)
    lab.step(f"PASS shared_wifi_dhcp: role {role} got a usable WLAN IPv4")
    return result


def wifi_ip(raw):
    choices=set()
    for value in re.findall(rb"\binet (\d+\.\d+\.\d+\.\d+)/\d+\b",raw):
        ip=ipaddress.IPv4Address(value.decode("ascii"))
        if ip in ROUTE and 16<=int(ip)-int(ROUTE.network_address)<255:
            choices.add(str(ip))
    if len(choices)!=1:
        raise lab.Fail("shared_wifi: expected a unique wlan0 address in the emulator LAN")
    return choices.pop()


def invite_from(nodes,app,host_ip):
    template=rf"gbalink1:{re.escape(host_ip)}:([1-9]\d{{0,4}}):[A-Za-z0-9_-]{{43}}:[A-Za-z0-9_-]{{32}}"
    matches=set()
    for n in nodes:
        if n.get("package")==app:
            text=n.get("text","")
            m=re.fullmatch(template,text,flags=re.ASCII)
            if m and int(m.group(1))<=65535:
                matches.add(text)
    if len(matches)==1:
        return matches.pop()
    return None


def click(device,app,label,seconds=24):
    node=lab.wait("required foreground button unavailable",
                  lambda:lab.find_node(device.dump(),app,label,actionable=True),seconds)
    device.tap(*lab.center(node))


def choose(device,app,ip,host):
    click(device,app,"Crear invitación" if host else "Pegar invitación")
    def dialog():
        nodes=device.dump()
        label="Copiar" if host else "Unirme"
        if lab.find_node(nodes,app,label,actionable=True) is not None:
            return nodes
        if lab.find_node(nodes,app,"Elige la IP de tu red local") is not None:
            network=lab.find_node(nodes,app,ip)
            if network is not None:
                device.tap(*lab.center(network))
        return None
    return lab.wait("network selection or invitation form unavailable",dialog,30)


def enter(device,app,token):
    def checked():
        nodes=device.dump()
        return lab.find_node(nodes,app,"Unirme",actionable=True) if lab.same_input(nodes,app,token) else None
    fields=[n for n in device.dump() if n.get("package")==app and n.get("class")=="android.widget.EditText"]
    if len(fields)!=1:
        raise lab.Fail("guest: private invitation form missing")
    device.tap(*lab.center(fields[0]))
    device.run("shell","sh","-s",private=("input text '"+token+"'\n").encode())
    submit=lab.wait("guest: exact invitation not in EditText",checked,20)
    def ime():
        return lab.ime_state(device.run("shell","dumpsys","input_method",seconds=5,optional=True))
    if ime() is True:
        device.run("shell","input","keyevent","4")
        lab.wait("guest: keyboard did not close",lambda:True if ime() is False else None,10)
        submit=lab.wait("guest: invitation changed after keyboard dismissal",checked,15)
    device.tap(*lab.center(submit))


def focus_kind(raw,app):
    # Don't log actual window titles: system/IME diagnostics are only labels.
    matches=re.findall(rb"(?m)^[ \t]*mCurrentFocus=Window\{[^\r\n]*? u\d+ ([^\s}]+)",raw or b"")
    if len(matches)!=1:
        return "unknown"
    name=matches[0].decode("ascii",errors="replace")
    if name==app+"/com.gitsnup.mgbaandroid.DirectActivity":
        return "game"
    if name.startswith(app+"/"):
        return "app-window"
    if name.startswith(("com.android.systemui/","com.google.android.permissioncontroller/",
                        "com.android.permissioncontroller/","com.android.settings/")):
        return "system-window"
    if name.startswith(("com.google.android.inputmethod.latin/","com.android.inputmethod.latin/")):
        return "keyboard"
    if name in ("Keyguard","StatusBar","NotificationShade"):
        return "system-window"
    return "other-window"


def color_kind(sample):
    if sample is None:
        return "unavailable"
    w,h,(r,g,b)=sample
    if w<=h:
        return "portrait"
    if b>200 and max(r,g)<60:
        return "blue"
    if min(r,g)>200 and b<60:
        return "amber"
    if g>200 and max(r,b)<60:
        return "green"
    if r>200 and max(g,b)<60:
        return "red"
    if max(r,g,b)<60:
        return "dark"
    return "other-color"


def initial_frame(device,role,app):
    last=None
    def probe():
        nonlocal last
        last=device.color(lab.png.fixture)
        return last[:2] if last is not None and last[2]=="blue" else None
    try:
        return lab.wait(f"dual_blue: role {role} did not display the accurate fixture signature",probe,45)
    except lab.Fail:
        raw=device.run("shell","dumpsys","window","windows",seconds=6,optional=True)
        signature=last[2] if last is not None else "unavailable"
        dims=f"{last[0]}x{last[1]}" if last is not None else "unknown"
        lab.step(f"INFO role {role} Android frame check: focus={focus_kind(raw,app)} "
                 f"capture={device.capture_state} dimensions={dims} signature={signature}")
        raise


def color(device,wanted):
    sample=device.color(lab.png.fixture)
    return sample[:2] if sample is not None and sample[2]==wanted else None


def wait_both(pool,devices,probe):
    work=[pool.submit(probe,d) for d in devices]
    return [f.result() for f in work]


def press_a(device,dimensions):
    # Fresh default A center from the real Player PadSettings/PadLayout.
    # A 160 ms stationary gesture spans frames, unlike a zero-duration key tap.
    w,h=dimensions
    x,y=str(round(.83*w)),str(round(.67*h))
    device.run("shell","input","swipe",x,y,x,y,"160")


def phases(device):
    return lab.safe_link_phases(device.run("logcat","-d","-v","raw","-s","MakerLinkLab:I",
                                           seconds=5,optional=True))


def run(args):
    if args.host_serial==args.guest_serial:
        raise lab.Fail("two different disposable AVDs are required")
    with tempfile.TemporaryDirectory(dir=args.private,prefix="link-dual-ui-") as root:
        root=Path(root)
        devices=[]
        apps=[]
        endpoint_paths=[args.materials/"player-host",args.materials/"player"]
        for role,serial in enumerate((args.host_serial,args.guest_serial)):
            p=root/str(role)
            p.mkdir()
            devices.append(lab.Device(args.adb,serial,p))
        if any(d.run("shell","getprop","ro.kernel.qemu").strip()!=b"1" for d in devices):
            raise lab.Fail("refusing anything other than two disposable SDK emulators")
        try:
            with ThreadPoolExecutor(max_workers=2) as network:
                requests=[network.submit(provision_wifi,d,i) for i,d in enumerate(devices)]
                ips=[job.result() for job in requests]
            if ips[0]==ips[1]:
                raise lab.Fail("shared_wifi: isolated/duplicate AVD WLAN addresses; no direct test")
            for role,(d,path) in enumerate(zip(devices,endpoint_paths)):
                apk=path/f"link-role{role}-qa.apk"
                app,component=lab.apk_gate(apk,path/"component.txt",args.materials/"peer",role)
                apps.append(app)
                d.run("shell","settings","put","secure","show_ime_with_hard_keyboard","1")
                d.run("install","--no-streaming",str(apk),seconds=75)
                d.run("shell","am","start","-n",component,seconds=25)
            if apps[0]==apps[1]:
                raise lab.Fail("the two exact role APKs did not produce distinct packages")
            lab.step("PASS shared_wifi: distinct AVD WLAN IPs; no redirect, relay or invitation rewrite")
            with ThreadPoolExecutor(max_workers=2) as pool:
                blue=wait_both(pool,devices,
                               lambda d:initial_frame(d,devices.index(d),apps[devices.index(d)]))
                lab.step("PASS dual_blue: both signed distinct role fixtures rendered blue")
                for d,app in zip(devices,apps):
                    d.tap(*lab.center(lab.open_link_menu(d,app)))
                h,g=devices
                choose(g,apps[1],ips[1],False)
                hnodes=choose(h,apps[0],ips[0],True)
                token=invite_from(hnodes,apps[0],ips[0])
                if token is None:
                    raise lab.Fail("host: invitation did not identify the host's WLAN address")
                enter(g,apps[1],token)
                del token,hnodes
                click(h,apps[0],"Aceptar",30)
                wait_both(pool,devices,lambda d:lab.wait("dual_tls: not both Android app peers paired",
                       lambda:True if "APP_PAIRED" in phases(d) else None,40))
                guest_phases=phases(g)
                if not all(x in guest_phases for x in ("TCP_CONNECTED","TLS_VERIFIED","HOST_APPROVED")):
                    raise lab.Fail("dual_tls: missing guest app wire milestones")
                lab.step("PASS dual_tls: guest Android reached host Android directly over WLAN and both paired")
                wait_both(pool,devices,lambda d:press_a(d,blue[devices.index(d)]))
                amber=wait_both(pool,devices,lambda d:lab.wait("dual_amber: incomplete first cable round",
                                                                 lambda:color(d,"amber"),40))
                lab.step("PASS dual_round_one: both Android games validated four serial exchanges and re-entered")
                wait_both(pool,devices,lambda d:press_a(d,amber[devices.index(d)]))
                wait_both(pool,devices,lambda d:lab.wait("dual_green: incomplete second cable round",
                                                         lambda:color(d,"green"),40))
                lab.step("PASS TWO ANDROID APK LINK: both fixtures green, eight exact serial transactions in two rounds")
        finally:
            for i,d in enumerate(devices):
                lab.step(f"Android Link role {i} phases: "+(" > ".join(phases(d)) or "(none)"))


if __name__=="__main__":
    p=argparse.ArgumentParser()
    for name in ("adb","host-serial","guest-serial"):
        p.add_argument("--"+name,required=True)
    for name in ("materials","private"):
        p.add_argument("--"+name,required=True,type=Path)
    try:
        run(p.parse_args())
    except (lab.Fail,OSError,ValueError,zipfile.BadZipFile,subprocess.TimeoutExpired) as exc:
        print("FAIL "+(str(exc) if isinstance(exc,lab.Fail) else "local dual fixture/ADB preflight error"),
              file=sys.stderr)
        sys.exit(1)
