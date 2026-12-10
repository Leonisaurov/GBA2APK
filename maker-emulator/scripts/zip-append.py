#!/usr/bin/env python3
import os
import sys
import zipfile
from pathlib import Path

output, dex, libs, assets = map(Path, sys.argv[1:5])
with zipfile.ZipFile(output, "a", zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
    for code in sorted(dex.glob("classes*.dex")):
        archive.write(code,code.name)
    if "classes.dex" not in archive.namelist():
        raise ValueError("No Android bytecode built")
    for library in sorted(libs.glob("*/libmain.so")):
        archive.write(library,"lib/"+library.parent.name+"/"+library.name)
    for asset in sorted(assets.glob("*")):
        if asset.is_file():
            archive.write(asset,"assets/"+asset.name,zipfile.ZIP_STORED if asset.suffix==".apk" else zipfile.ZIP_DEFLATED)
