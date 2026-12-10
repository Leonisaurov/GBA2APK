#!/usr/bin/env python3
"""Compile and sign a 16 MiB, original ABI4 probe for Player menu qualification."""
import argparse
import base64
from pathlib import Path
import struct
import subprocess
import sys
import tempfile
import zlib

LAB=Path(__file__).resolve().parent
sys.path.insert(0,str(LAB.parent))
import fixtures

SIZE=16*1024*1024
MARK=0x4000


def create(out,llvm):
    out.mkdir(mode=0o700)
    with tempfile.TemporaryDirectory(dir=out,prefix="build.") as raw:
        work=Path(raw)
        elf=work/"guest.elf"
        subprocess.run([str(llvm/"clang"),"--target=arm-none-eabi","-mcpu=arm7tdmi",
                        "-marm","-ffreestanding","-fno-builtin","-nostdlib","-fuse-ld=lld",
                        "-Os","-Wall","-Wextra","-Werror",
                        "-Wl,-T,"+str(LAB/"guest.ld"),str(LAB/"guest.s"),str(LAB/"guest.c"),"-o",str(elf)],check=True)
        rawrom=work/"body"
        subprocess.run([str(llvm/"llvm-objcopy"),"-O","binary",str(elf),str(rawrom)],check=True)
        base=bytearray(rawrom.read_bytes())
        assert 192<len(base)<MARK and base[0xa0:0xb0]==b"COOP LAB V4 QDV4"
        base[0xbd]=(-0x19-sum(base[0xa0:0xbd]))&255
        base.extend(bytes(SIZE-len(base)))
        output=bytearray(base)
        output[MARK]=0x73
        prefix=b"BPS1"+fixtures.bps_vli(SIZE)*2
        suffix=(fixtures.bps_vli((MARK-1)<<2)+b"\x81"+bytes([output[MARK]])+
                fixtures.bps_vli((SIZE-MARK-2)<<2)+struct.pack("<II",zlib.crc32(base),zlib.crc32(output)))
        payload=(b"GCPR\1\4\0\0"+struct.pack(">II",SIZE,SIZE)+fixtures.sha(base)+
                 fixtures.sha(prefix+suffix)+fixtures.sha(output))
        key=work/"ephemeral.pem"
        subprocess.run(["openssl","genpkey","-algorithm","EC","-pkeyopt","ec_paramgen_curve:P-256",
                        "-out",str(key)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        public=subprocess.check_output(["openssl","pkey","-in",str(key),"-pubout","-outform","DER"])
        signature=subprocess.check_output(["openssl","dgst","-sha256","-sign",str(key)],input=fixtures.DOMAIN+payload)
        assert len(public)==91 and 8<=len(signature)<=72
    record=payload+bytes([len(signature)])+signature
    bad=bytearray(record);bad[-1]^=1
    for name,data in (("CoopLabCart.gba",base),("expected.rom",output),("expected.profile",record),
                      ("CoopLabPlain.bps",fixtures.bps(prefix,suffix,b"")),
                      ("CoopLabSigned.bps",fixtures.bps(prefix,suffix,record)),
                      ("CoopLabBadSignature.bps",fixtures.bps(prefix,suffix,bad)),
                      ("lab-spki.b64",base64.b64encode(public))):
        (out/name).write_bytes(data)
    print("PASS compiled original 16 MiB probe and sparse signed/unsigned BPS, ephemeral authority destroyed")


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out",required=True,type=Path)
    p.add_argument("--llvm",required=True,type=Path)
    args=p.parse_args()
    create(args.out,args.llvm)
