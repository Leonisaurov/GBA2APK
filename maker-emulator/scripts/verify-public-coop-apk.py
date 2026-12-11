#!/usr/bin/env python3
"""Fail-closed Maker public co-op package separation gate (no fixture material)."""
import argparse
import io
from pathlib import Path
import re
import struct
import subprocess
import tempfile
import zipfile

PROFILE="assets/coop-profile.v1"
TEMPLATE="assets/player.apk"
PLAYER="app.gbamaker.game.g0000000000000000"
MAKER="app.gbamaker.maker"
ABI=("arm64-v8a","x86_64")
FORBIDDEN=re.compile(r"\.(?:gba|agb|gb|gbc|sav|srm|ss[0-9]|state|bios|p12|pfx|jks|keystore|pem|key|pk8|ips32?|ips|bps|ups|xdelta3?|vcdiff|ppf|aps)$",re.I)
MAX_ENTRY=32*1024*1024


def require(ok,message):
    if not ok:raise ValueError(message)


def inventory(z,kind):
    names=set()
    for info in z.infolist():
        path=info.filename
        require(not path.startswith("/") and "\\" not in path and
                all(part not in ("",".","..") for part in path.rstrip("/").split("/")),
                "APK archive path not canonical")
        require(path.casefold() not in names, "duplicate or ambiguous APK archive path")
        names.add(path.casefold())
        base=path.rsplit("/",1)[-1].casefold()
        require(base!="private-battle.cap" and "battle-import-lab" not in path.casefold().split("/"),
                f"{kind} APK contains private battle lab data")
        require(not FORBIDDEN.search(path) and
                (base!="coop-profile.v1" or (kind=="generated" and path==PROFILE)),
                f"{kind} APK contains forbidden ROM, patch, profile, save or signing material")
        if not info.is_dir():
            with z.open(info) as data: head=data.read(192)
            patched=head.startswith((b"BPS1",b"UPS1",b"PATCH",b"IPS32",b"PPF30",b"\xd6\xc3\xc4"))
            cart=(len(head)==192 and head[3]&0x0f==0x0a and head[0xb2]==0x96 and
                  (-sum(head[0xa0:0xbd])-0x19)&0xff==head[0xbd])
            require(not patched and not cart,f"{kind} APK contains patch or GBA payload regardless of extension")
        if base.endswith(".apk"):
            require(kind=="maker" and path==TEMPLATE, "unexpected embedded APK")
    return {i.filename:i for i in z.infolist()}


def read(z,index,name):
    require(name in index and 0<index[name].file_size<=MAX_ENTRY,"APK entry absent or oversized")
    return z.read(index[name])


def dex_defines(dex,descriptor):
    """Check class_def, not just a string/class reference that could be unused."""
    if len(dex)<112 or not re.fullmatch(rb"dex\n03[5-9]\x00|dex\n040\x00",dex[:8]):return False
    def u32(off):return struct.unpack_from("<I",dex,off)[0]
    if u32(32)!=len(dex) or u32(36)!=112 or u32(40)!=0x12345678:return False
    string_n,string_off,type_n,type_off=u32(56),u32(60),u32(64),u32(68)
    class_n,class_off=u32(96),u32(100)
    def table(n,off,stride):return 112<=off<=len(dex) and n<=(len(dex)-off)//stride
    if not (table(string_n,string_off,4) and table(type_n,type_off,4) and table(class_n,class_off,32)):
        return False
    encoded=descriptor.encode("ascii")+b"\0"
    for i in range(class_n):
        t=u32(class_off+32*i)
        if t>=type_n:return False
        ix=u32(type_off+4*t)
        if ix>=string_n:return False
        pos=u32(string_off+4*ix)
        if pos>=len(dex):return False
        for shift in range(0,35,7):
            if pos>=len(dex):return False
            byte=dex[pos];pos+=1
            if byte<128:break
        else:return False
        if dex[pos:pos+len(encoded)]==encoded:return True
    return False


def artifacts(maker,descriptor):
    with zipfile.ZipFile(maker) as outer:
        first=inventory(outer,"maker")
        p=read(outer,first,TEMPLATE)
    with zipfile.ZipFile(io.BytesIO(p)) as inner:
        second=inventory(inner,"template")
        for abi in ABI:
            lib=read(inner,second,f"lib/{abi}/libmain.so")
            machine=183 if abi=="arm64-v8a" else 62
            require(len(lib)>=64 and lib[:6]==b"\x7fELF\x02\x01" and
                    struct.unpack_from("<H",lib,18)[0]==machine, "Player ABI missing or binary mismatched")
        require(any(dex_defines(read(inner,second,name),descriptor)
                    for name in second if re.fullmatch(r"classes(?:[2-9]|[1-9][0-9]+)?\.dex",name)),
                "Player template does not define required co-op class")
    return p


def command(args):
    proc=subprocess.run(args,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL,text=True,timeout=45)
    require(proc.returncode==0,"Android verification tool rejected APK")
    return proc.stdout


def signed(apk,pack,cert,aapt,signer):
    metadata=command([aapt,"dump","badging",str(apk)])
    matches=re.findall(r"(?m)^package: name='([^']+)' versionCode='([1-9][0-9]*)' versionName='([0-9]+\.[0-9]+\.[0-9]+)'",metadata)
    require(len(matches)==1 and matches[0][0]==pack,"unexpected Android package/version")
    report=command([signer,"verify","--verbose","--print-certs",str(apk)])
    require("Verified using v2 scheme (APK Signature Scheme v2): true" in report.splitlines(),"missing verified scheme v2")
    hashes=re.findall(r"(?m)^Signer #[0-9]+ certificate SHA-256 digest: ([0-9A-Fa-f]{64})$",report)
    require([x.lower() for x in hashes]==[cert.lower()],"unexpected release/candidate signing identity")
    return matches[0][1:]


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("maker",type=Path)
    p.add_argument("--coop-class",required=True,help="An exact Player-only JVM descriptor, Lpath/Class;")
    p.add_argument("--cert-sha256",required=True,help="Trusted public SHA-256 of the signing certificate, not a key")
    p.add_argument("--aapt2",default="aapt2")
    p.add_argument("--apksigner",default="apksigner")
    args=p.parse_args()
    try:
        require(re.fullmatch(r"[0-9a-fA-F]{64}",args.cert_sha256),"invalid certificate fingerprint")
        require(re.fullmatch(r"L[A-Za-z0-9_$/]+;",args.coop_class),"invalid support class descriptor")
        version=signed(args.maker,MAKER,args.cert_sha256,args.aapt2,args.apksigner)
        payload=artifacts(args.maker,args.coop_class)
        with tempfile.TemporaryDirectory(prefix="maker-coop-verify-") as tmp:
            template=Path(tmp)/"player.apk"
            template.write_bytes(payload)
            require(signed(template,PLAYER,args.cert_sha256,args.aapt2,args.apksigner)==version,
                    "Maker and embedded Player versions differ")
        print("PASS public Maker/Player signatures, manifest, ABI contents, co-op support class and payload separation")
    except (ValueError,OSError,zipfile.BadZipFile,struct.error,subprocess.TimeoutExpired) as e:
        # Never dump APK member names, tool stdout/stderr, or local caller paths.
        print("FAIL public Maker co-op gate: "+(str(e) if type(e) is ValueError else type(e).__name__))
        return 1
    return 0


if __name__=="__main__":
    raise SystemExit(main())
