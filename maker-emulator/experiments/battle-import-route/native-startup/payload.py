#!/usr/bin/env python3
"""Validate and extract only the stock public Android Player's x86_64 libmain."""
import argparse
import hashlib
import io
from pathlib import Path
import subprocess
import tempfile
import zipfile

PIN="599d02a02adf8fbf87f054a3684c9593cf1f1a82179b0121310d6e025a3f471f"
LIB="lib/x86_64/libmain.so"
SYMBOLS=("nativeOpen","nativeFrame","nativeClose")
JNI="Java_com_gitsnup_mgbaandroid_DirectActivity_"

def extract(release):
    if release.stat().st_size>8*1024*1024 or hashlib.sha256(release.read_bytes()).hexdigest()!=PIN:
        raise ValueError("Need exact stock public Maker 0.1.32 package")
    with zipfile.ZipFile(release) as src:
        names=src.namelist()
        if names.count("assets/player.apk")!=1: raise ValueError("stock Player missing")
        with zipfile.ZipFile(io.BytesIO(src.read("assets/player.apk"))) as p:
            names=p.namelist()
            if len(names)!=len(set(names)) or {x for x in names if x.lower().endswith((".gba",".bps",".cap",".sav"))}:
                raise ValueError("Need empty stock template")
            data=p.read(LIB)
    with tempfile.TemporaryDirectory(prefix="stock-jni-check.") as directory:
        src=Path(directory)/"libmain.so";src.write_bytes(data)
        hdr=subprocess.check_output(["readelf","--file-header",str(src)],text=True)
        sym=subprocess.check_output(["readelf","--dyn-syms","--wide",str(src)],text=True)
        if "X86-64" not in hdr or "DYN" not in hdr:raise ValueError("unexpected native ABI")
        got={line.split()[-1] for line in sym.splitlines() if "GLOBAL" in line and "DEFAULT" in line and " UND " not in line}
        if not all(JNI+s in got for s in SYMBOLS):raise ValueError("missing required stock JNI")
    return data

if __name__=="__main__":
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument("stock_maker",type=Path)
    ap.add_argument("out",type=Path)
    args=ap.parse_args()
    args.out.write_bytes(extract(args.stock_maker))
    print("PASS stock x86_64 ELF custody and three exact Player JNI exports; nothing executed")
