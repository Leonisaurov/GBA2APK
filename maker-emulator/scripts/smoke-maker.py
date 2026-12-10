#!/usr/bin/env python3
"""Real no-credentials Android CI smoke. Use only on a fresh dedicated AVD."""
import os
import argparse, hashlib, re, struct, subprocess, tempfile, time, uuid
import xml.etree.ElementTree as ET
from pathlib import Path

MAKER = "app.gbamaker.maker"
PLAYER = "com.gitsnup.mgbaandroid.PlayerActivity"

def rom():
    # ARMv4T program: remember SRAM[0] and set a marker. The framebuffer is
    # red before initial persistence and green after the marker survives a reboot.
    cart=bytearray(512)
    # Literal pool starts at 0x110. The loop watches active-low KEYINPUT
    # bit 0 (A). Once pressed, it leaves the backdrop blue until relaunch.
    code=[0xe59f0048, 0xe5d01000, 0xe3510042, 0x03a02e3e, 0x13a0201f,
          0xe3a01042, 0xe5c01000, 0xe59f0030, 0xe1c020b0, 0xe59f002c,
          0xe3a01000, 0xe1c010b0, 0xe59f0024,
          0xe1d010b0, 0xe3110001, 0x1afffffc, 0xe59f000c, 0xe3a02c7c,
          0xe1c020b0, 0xeafffffe, 0x0e000000, 0x05000000, 0x04000000,
          0x04000130]
    struct.pack_into("<I",cart,0,0xea00002e)  # Jump to 0xc0.
    cart[0xa0:0xac]=b"MAKER SAVET "
    cart[0xac:0xb0]=b"BQZX"
    cart[0xb2]=0x96
    cart[0xbd]=(-sum(cart[0xa0:0xbd])-0x19)&255
    struct.pack_into("<24I",cart,0xc0,*code)
    cart[0x130:0x139]=b"SRAM_V113"
    return bytes(cart)

def adb(*args, binary=False, check=True, timeout=35):
    out=subprocess.run(["adb",*args],capture_output=True,timeout=timeout,check=False)
    if check and out.returncode:
        raise RuntimeError(f"adb {args!r}: {out.stderr.decode(errors='replace')}")
    return out.stdout if binary else out.stdout.decode(errors="replace")

def wait_for(label, probe, seconds=75):
    stop=time.monotonic()+seconds
    err=None
    while time.monotonic()<stop:
        try:
            v=probe()
            if v: return v
        except (RuntimeError, ET.ParseError, subprocess.TimeoutExpired) as x: err=x
        time.sleep(1)
    raise RuntimeError(f"{label} not observed; most recent error {err}")

def nodes():
    adb("shell","uiautomator","dump","/sdcard/gbamaker-smoke-window.xml",timeout=9)
    data=adb("exec-out","cat","/sdcard/gbamaker-smoke-window.xml")
    return list(ET.fromstring(data).iter("node"))

def locate(choose):
    for n in nodes():
        if choose(n.attrib):
            m=re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]",n.attrib.get("bounds",""))
            if not m: continue
            x,y,X,Y=map(int,m.groups())
            if X>x and Y>y: return (str((x+X)//2),str((y+Y)//2))

def tap(choose,label,seconds=75):
    xy=wait_for(label,lambda:locate(choose),seconds)
    adb("shell","input","tap",*xy)

def exact(text):
    return lambda a:a.get("text")==text or a.get("content-desc")==text

def downloads():
    # Force selection through the drawer if available. A title alone is not
    # evidence that the active provider's root is /sdcard/Download.
    def drawer(a):
        return a.get("content-desc") in ("Show roots","Open navigation drawer")
    wait_for("DocumentsUI",lambda:locate(drawer) or locate(exact("Downloads")))
    nav=locate(drawer)
    if nav:
        adb("shell","input","tap",*nav)
    tap(lambda a:exact("Downloads")(a)
        and not a.get("resource-id","").endswith(":id/toolbar_title"),"Downloads directory")

class Screen:
    def __init__(self,raw):
        if len(raw)<12: raise RuntimeError("invalid raw screencap")
        self.w,self.h,fmt=struct.unpack_from("<III",raw)
        self.stride={1:4,2:4,3:3}.get(fmt)
        if not self.stride or not (1<=self.w<=8192 and 1<=self.h<=8192):
            raise RuntimeError(f"unsupported screencap {self.w}x{self.h} format {fmt}")
        self.head=len(raw)-self.w*self.h*self.stride
        if self.head not in (12,16): raise RuntimeError(f"unexpected screencap header {self.head}")
        self.raw=raw

    def rgb(self,x,y):
        idx=self.head+(y*self.w+x)*self.stride
        return tuple(self.raw[idx:idx+3])

def screenshot():
    return Screen(adb("exec-out","screencap",binary=True))

def tone(kind):
    idx={"red":0,"green":1,"blue":2}[kind]
    def test():
        f=screenshot()
        for dx in (-8,0,8):
            for dy in (-8,0,8):
                pixel=f.rgb(f.w//2+dx,f.h//2+dy)
                if pixel[idx]<=175 or any(x>=55 for i,x in enumerate(pixel) if i!=idx):
                    return False
        return True
    return test

def a_geometry(w,h):
    # Pin these default layout values to android-ui.c _layout(), size=100%,
    # position=low. No per-device absolute clicks.
    if w<144 or h<144: raise ValueError("SDL view too small")
    cell=max(18,min(max(20,min(min(w,h)//11,120)),min(w,h)//8))
    lo,hi=cell*2,w//2-cell*2
    dpx=lo if hi<lo else max(lo,min(w//5,hi))
    dpy=max(8+3*cell,min(h-3*cell,h-2*cell))
    return (w-dpx+cell//2,dpy-cell-cell//2,cell)

def sdl_surface_boxes(f):
    # Prefer the actual SurfaceView (when exposed by UiAutomator) so system
    # bars and cutouts do not change dummy coordinates. Independently try
    # the fullscreen projection and do not tap without a visible edge.
    bounds=[(0,0,f.w,f.h)]
    for n in nodes():
        a=n.attrib
        if a.get("class") not in ("android.view.SurfaceView","org.libsdl.app.SDLSurface"):
            continue
        nums=re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]",a.get("bounds",""))
        if nums:
            x,y,X,Y=map(int,nums.groups())
            if 0<=x<X<=f.w and 0<=y<Y<=f.h and min(X-x,Y-y)>=144:
                bounds.insert(0,(x,y,X,Y))
    return bounds

def visible_a(f,surface):
    x0,y0,X,Y=surface
    x,y,c=a_geometry(X-x0,Y-y0)
    x+=x0;y+=y0
    if not (2<=x< x+c+1 < f.w and 2<=y< y+c+1 < f.h):
        return None
    # Red or black areas of the synthetic ROM have little green and blue.
    # The semi-transparent gray A button introduces both channels, and a
    # real fill has matching contrast on multiple sides at one location.
    def gray(x,y): return min(f.rgb(x,y)[1:])
    edges=[]
    for fraction in (1,2,3):
        offset=c*fraction//4
        edges.extend((gray(x+2,y+offset)-gray(x-2,y+offset),
                      gray(x+c-3,y+offset)-gray(x+c+1,y+offset),
                      gray(x+offset,y+2)-gray(x+offset,y-2),
                      gray(x+offset,y+c-3)-gray(x+offset,y+c+1)))
    if sum(e>=12 for e in edges)>=8:
        return x+c//2,y+c//2
    return None

def drive_a():
    f=screenshot()
    # UIAutomator is optional; some SDL views expose no accessibility node.
    try: boxes=sdl_surface_boxes(f)
    except (RuntimeError,ET.ParseError,subprocess.TimeoutExpired):
        boxes=[(0,0,f.w,f.h)]
    xy=next((xy for b in boxes if (xy:=visible_a(f,b))),None)
    if not xy:
        raise RuntimeError("SDL frame present, but aligned visible A control not found")
    x,y=map(str,xy)
    adb("shell","input","touchscreen","swipe",x,y,x,y,"220")
    wait_for("on-screen A reaches GBA KEYINPUT and paints blue",tone("blue"),12)

def one_launch(pkg, kind):
    adb("logcat","-c")
    msg=adb("shell","am","start","-W","-n",f"{pkg}/{PLAYER}")
    if "Error" in msg: raise RuntimeError(msg)
    wait_for("mGBA first presented frame",lambda:"First mGBA frame presented" in adb("logcat","-d","-s","GbaMakerPlayer:I"))
    if os.environ.get("MAKER_TEST_SILENT") == "1":
        lines=adb("logcat","-d","-s","GbaMakerPlayer:I")
        if "Audio unavailable; continuing in silent mode" not in lines:
            raise RuntimeError("CI promised a forced audio failure, but did not enter the silent path")
    wait_for(f"{kind} SRAM-backed framebuffer",tone(kind))

def run(args):
    if adb("shell","getprop","ro.kernel.qemu").strip()!="1":
        raise RuntimeError("Must run on a disposable AVD, never on a phone")
    if adb("shell","getprop","sys.boot_completed").strip()!="1":
        raise RuntimeError("AVD not booted")
    # No account, no user ROM, no testing on a device with an existing package.
    with tempfile.TemporaryDirectory(prefix="maker-device-smoke-") as raw:
        tmp=Path(raw)
        stem="MakerBattery"+uuid.uuid4().hex[:10]
        fixture=tmp/(stem+".gba")
        fixture.write_bytes(rom())
        package="app.gbamaker.game.g"+hashlib.sha256(rom()).hexdigest()[:16]
        existing=adb("shell","pm","list","packages")
        if any(f"package:{x}" in existing.splitlines() for x in (MAKER,package)):
            raise RuntimeError("Packages already installed; use a fresh AVD")
        rom_dst=f"/sdcard/Download/{stem}.gba"
        apk_dst=f"/sdcard/Download/{stem}-GBA.apk"
        try:
            adb("push",str(fixture),rom_dst)
            adb("install",str(args.maker),timeout=90)
            adb("shell","am","start","-W","-n",f"{MAKER}/{MAKER}.MakerActivity")
            tap(exact("Elegir ROM .gba"),"Maker's input button")
            downloads()
            tap(exact(fixture.name),"synthetic .gba file")
            tap(exact("Guardar APK firmada"),"Maker's Export button",120)
            downloads()
            tap(lambda n:n.get("resource-id","").endswith(":id/button_save")
                    or n.get("text") in ("Save","SAVE"),"DocumentsUI save button")
            wait_for("SAF export",lambda:locate(lambda a:a.get("text","").startswith("APK guardada.")),120)
            result=tmp/"fixture-signed.apk"
            adb("pull",apk_dst,str(result),timeout=90)
            subprocess.run([str(args.apksigner),"verify","--verbose",str(result)],check=True)
            adb("install",str(result),timeout=90)
            one_launch(package,"red")
            drive_a()
            time.sleep(5)  # Allow the stock mGBA save clean/sync past confirmed frames.
            adb("shell","input","keyevent","KEYCODE_BACK")
            time.sleep(3)
            adb("shell","am","force-stop",package)
            one_launch(package,"green")
            drive_a()
            print("PASS native Android SAF import/export, AndroidKeyStore-signed child install, frame, visible touchscreen A, and battery save relaunch")
        finally:
            for pkg in (package,MAKER):
                adb("uninstall",pkg,check=False)
            adb("shell","rm","-f",rom_dst,apk_dst,"/sdcard/gbamaker-smoke-window.xml",check=False)

if __name__=="__main__":
    p=argparse.ArgumentParser()
    p.add_argument("--maker",type=Path)
    p.add_argument("--apksigner",type=Path)
    p.add_argument("--fixture",type=Path,help="Fixture-only mode; no device used")
    args=p.parse_args()
    if args.fixture:
        args.fixture.write_bytes(rom())
    elif args.maker and args.apksigner:
        run(args)
    else:
        p.error("Specify --fixture or both --maker and --apksigner")
