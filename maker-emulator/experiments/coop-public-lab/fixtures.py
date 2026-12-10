#!/usr/bin/env python3
"""Build original synthetic GBA/BPS/GCPR fixtures using a new ephemeral P-256 key."""
import argparse
import base64
import hashlib
from pathlib import Path
import struct
import subprocess
import tempfile
import zlib

DOMAIN=b"GBA2APK/COOP-PROFILE/V1\0"
PROFILE="assets/coop-profile.v1"


def sha(data):return hashlib.sha256(data).digest()


def bps_vli(n):
    out=bytearray()
    while n>=128:
        out.append(n&127)
        n=(n>>7)-1
    return bytes(out)+bytes([n|128])


def roms(abi):
    rom=bytearray(16*1024*1024)
    struct.pack_into("<I",rom,0,0xea00002e)
    rom[0xa0:0xac]=b"COOP LAB QA "
    rom[0xac:0xb0]=f"QCP{abi}".encode("ascii")
    rom[0xb0:0xb2]=b"00"
    rom[0xb2]=0x96
    rom[0xbd]=(-0x19-sum(rom[0xa0:0xbd]))&255
    # Original ARM self-loop; patch modifies non-instruction fixture bytes.
    struct.pack_into("<I",rom,0xc0,0xeafffffe)
    rom[0x1c0:0x1c8]=b"LAB BASE"
    modified=bytearray(rom)
    modified[0x1c0:0x1c8]=b"LAB DIFF"
    return bytes(rom),bytes(modified)


def patch_sections(base,target):
    # One eight-byte fixture marker changes. SourceRead keeps the 16 MiB
    # test cartridge compact without any data from commercial carts.
    start,end=0x1c0,0x1c8
    assert base[:start]==target[:start] and base[end:]==target[end:]
    prefix=b"BPS1"+bps_vli(len(base))+bps_vli(len(target))
    suffix=(bps_vli((start-1)<<2)+bps_vli(((end-start-1)<<2)|1)+target[start:end]
            +bps_vli((len(target)-end-1)<<2))
    suffix+=struct.pack("<II",zlib.crc32(base),zlib.crc32(target))
    return prefix,suffix


def bps(prefix,suffix,metadata):
    before_crc=prefix+bps_vli(len(metadata))+metadata+suffix
    return before_crc+struct.pack("<I",zlib.crc32(before_crc))


def create(out,abi):
    out.mkdir(mode=0o700)
    base,patched=roms(abi)
    prefix,suffix=patch_sections(base,patched)
    payload=b"GCPR"+bytes((1,abi,0,0))+struct.pack(">II",len(base),len(patched))
    payload+=sha(base)+sha(prefix+suffix)+sha(patched)
    assert len(payload)==112
    with tempfile.TemporaryDirectory(dir=out,prefix="key.") as tmp:
        key=Path(tmp)/"ephemeral.pem"
        subprocess.run(["openssl","genpkey","-algorithm","EC","-pkeyopt","ec_paramgen_curve:P-256",
                        "-out",str(key)],check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        public=subprocess.check_output(["openssl","pkey","-in",str(key),"-pubout","-outform","DER"])
        signature=subprocess.check_output(["openssl","dgst","-sha256","-sign",str(key)],input=DOMAIN+payload)
    assert 8<=len(signature)<=72 and len(public)==91
    record=payload+bytes([len(signature)])+signature
    (out/"CoopLabCart.gba").write_bytes(base)
    (out/"CoopLabSigned.bps").write_bytes(bps(prefix,suffix,record))
    (out/"CoopLabPlain.bps").write_bytes(bps(prefix,suffix,b""))
    bad=bytearray(record);bad[-1]^=1
    (out/"CoopLabBadSignature.bps").write_bytes(bps(prefix,suffix,bad))
    (out/"expected.rom").write_bytes(patched)
    (out/"expected.profile").write_bytes(record)
    (out/"lab-spki.b64").write_bytes(base64.b64encode(public))
    return public,record


def self_test(abi):
    assert [bps_vli(x).hex() for x in (0,1,127,128,129,16512)]==["80","81","ff","0080","0180","000080"]
    with tempfile.TemporaryDirectory() as raw:
        out=Path(raw)/"test";public,record=create(out,abi)
        base,target=roms(abi)
        sig=out/"sig";sig.write_bytes(record[113:])
        pub=out/"public.pem"
        pub.write_bytes(subprocess.check_output(["openssl","pkey","-pubin","-inform","DER","-pubout"],input=public))
        subprocess.run(["openssl","dgst","-sha256","-verify",str(pub),"-signature",str(sig)],
                       input=DOMAIN+record[:112],check=True,stdout=subprocess.DEVNULL)
        prefix,suffix=patch_sections(base,target)
        assert record[:8]==b"GCPR"+bytes((1,abi,0,0))
        assert record[16:48]==sha(base) and record[48:80]==sha(prefix+suffix) and record[80:112]==sha(target)
        signed=(out/"CoopLabSigned.bps").read_bytes()
        plain=(out/"CoopLabPlain.bps").read_bytes()
        bad=(out/"CoopLabBadSignature.bps").read_bytes()
        assert len({signed,plain,bad})==3 and base!=target and signed.endswith(struct.pack("<I",zlib.crc32(signed[:-4])))
        assert not list(out.glob("key.*"))
    print("PASS original GBA, BPS CRC, exact GCPR pin/signature fields, controls and ephemeral key cleanup")


if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--fixtures",type=Path)
    p.add_argument("--self-test",action="store_true")
    p.add_argument("--abi",type=int,choices=(4,7),default=4)
    a=p.parse_args()
    if a.self_test:self_test(a.abi)
    elif a.fixtures:create(a.fixtures,a.abi)
    else:p.error("select --fixtures or --self-test")
