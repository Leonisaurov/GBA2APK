#!/usr/bin/env python3
"""Generate authored fixture data only, with two disposable in-process authorities via OpenSSL."""
import hashlib
import importlib.util
from pathlib import Path
import struct
import subprocess
import sys
import tempfile

helper=Path(__file__).resolve().parents[1]/"coop-public-lab"/"fixtures.py"
spec=importlib.util.spec_from_file_location("authored_coop_fixtures",helper)
authored=importlib.util.module_from_spec(spec)
spec.loader.exec_module(authored)
bps,bps_vli,patch_sections,roms=authored.bps,authored.bps_vli,authored.patch_sections,authored.roms

def sha(b):
    return hashlib.sha256(b).digest()

def sign(key,payload):
    return subprocess.check_output(["openssl","dgst","-sha256","-sign",str(key)],input=payload)

def make_key(path):
    subprocess.run(["openssl","genpkey","-algorithm","EC","-pkeyopt","ec_paramgen_curve:P-256","-out",str(path)],
                   check=True, stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    return subprocess.check_output(["openssl","pkey","-in",str(path),"-pubout","-outform","DER"])

def generate(out,template):
    # Reuse the already authored lab cart and offset/commands; execute no cartridge.
    base,target=roms(7)
    prefix,commands=patch_sections(base,target)
    domain=b"GBA2APK:private-battle-import:v1\0"
    body=b"GBA2BTL\1"+struct.pack(">I",len(target))+sha(target)+struct.pack(">IQQ",3,0,0)
    with tempfile.TemporaryDirectory(dir=out,prefix="throwaway-") as keydir:
        mk,pk=(Path(keydir)/n for n in ("maker.pem","player.pem"))
        pub,run=make_key(mk),make_key(pk)
        cap=body+sign(pk,body)
        data=domain+struct.pack(">II",len(base),len(target))+sha(base)+sha(prefix+bps_vli(0)+commands)+sha(target)+sha(cap)
        outer=sign(mk,data)
    assert len(pub)==len(run)==91 and len(body)==64 and pub!=run
    meta=b"GBT2"+struct.pack(">H",len(cap))+cap+outer
    bad=meta[:-1]+bytes([meta[-1]^1])
    (out/"BattleLabCart.gba").write_bytes(base)
    (out/"BattleLabSigned.bps").write_bytes(bps(prefix,commands,meta))
    (out/"BattleLabDenied.bps").write_bytes(bps(prefix,commands,bad))
    (out/"expected.profile").write_bytes(cap)
    (out/"expected.sha256").write_text(sha(target).hex()+"\n")
    (out/"runtime.pub").write_bytes(run)
    # Template is mixed with the public key before the final pin is supplied.
    (out/"authority.policy").write_bytes(b"GBABLA1"+pub+run)
    assert not list(out.glob("throwaway-*"))
    if template:
        finish_policy(out,template)

def finish_policy(out,template):
    (out/"v1.policy").write_bytes((out/"authority.policy").read_bytes()+sha(template.read_bytes()))

if __name__=="__main__":
    if len(sys.argv)!=2:raise SystemExit("Usage: fixtures.py owned-directory")
    out=Path(sys.argv[1])
    generate(out,None)
