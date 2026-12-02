#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 5 ]] || { echo "Uso: $0 build-tools fabrica-apkc.apk fabrica-sdk.apk juego-apkc.apk juego-sdk.apk" >&2; exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
sdk=$1
for apk in "$2" "$3" "$4" "$5"; do "$sdk/apksigner" verify "$apk"; done
bash "$root/factory/check-android-package-contract.sh" "$sdk/aapt2" "$2" "$4"
bash "$root/factory/check-android-package-contract.sh" "$sdk/aapt2" "$3" "$5"
python3 - "$sdk/dexdump" "${@:2}" <<'PY'
import io
import os
import re
import subprocess
import sys
import tempfile
from zipfile import ZipFile

def dex(z):
    return sorted(n for n in z.namelist() if re.fullmatch(r"classes(?:\d+)?\.dex", n))

def descriptors(z, required):
    seen = set()
    with tempfile.TemporaryDirectory() as folder:
        for number, path in enumerate(dex(z)):
            name = os.path.join(folder, f"{number}.dex")
            with open(name, "wb") as f:
                f.write(z.read(path))
            dump = subprocess.run([sys.argv[1], "-f", name], check=True, text=True, stdout=subprocess.PIPE).stdout
            current = set(re.findall(r"Class descriptor\s+: '(L[^']+;)'", dump))
            if not current or current & seen:
                raise ValueError("DEX vacío o clase repetida")
            seen |= current
    if not required <= seen:
        raise ValueError("Faltan clases esperadas: " + repr(sorted(required - seen)))
    return len(seen)

def payload(z, predicate):
    names = z.namelist()
    if len(names) != len(set(names)):
        raise ValueError("Entradas duplicadas en el ZIP")
    return {name: z.read(name) for name in names if not name.endswith("/") and predicate(name)}

def resource(name):
    return name.startswith(("org/eclipse/jdt/", "org/mozilla/", "com/android/",
                            "META-INF/services/com.android.tools.r8."))

def compiler(z):
    with ZipFile(io.BytesIO(z.read("assets/compiler.zip"))) as assets:
        files = payload(assets, lambda _: True)
    # Compare the platform classes, not ZIP timestamps of the staged SDK stub.
    with ZipFile(io.BytesIO(files.pop("android.jar"))) as platform:
        classes = payload(platform, lambda _: True)
        if not classes or any(not n.endswith(".class") for n in classes):
            raise ValueError("El SDK interno no contiene únicamente clases")
    return files, classes

with ZipFile(sys.argv[2]) as apkc, ZipFile(sys.argv[3]) as sdk:
    required = {"Lcom/gba2apk/factory/FactoryActivity;", "Lcom/gba2apk/factory/Factory;",
                "Lorg/eclipse/jdt/core/compiler/batch/BatchCompiler;",
                "Lorg/mozilla/javascript/Context;", "Lcom/android/tools/r8/D8;",
                "Lcom/android/apksig/ApkSigner;"}
    a, b = descriptors(apkc, required), descriptors(sdk, required)
    res = payload(apkc, resource)
    if not res or res != payload(sdk, resource):
        raise ValueError("Los recursos Java de ambos backend difieren")
    if apkc.read("assets/demo.gba") != sdk.read("assets/demo.gba") or compiler(apkc) != compiler(sdk):
        raise ValueError("Los assets del traductor o la demo difieren")
    print(f"PASS Fábricas: mismos assets y {len(res)} recursos Java; clases {a}/{b}, DEX {len(dex(apkc))}/{len(dex(sdk))}")

with ZipFile(sys.argv[4]) as apkc, ZipFile(sys.argv[5]) as sdk:
    for z in (apkc, sdk):
        names = z.namelist()
        if any(not re.fullmatch(r"AndroidManifest\.xml|classes(?:\d+)?\.dex|assets/pcm-[0-9a-f]{8}-[01]\.wav", n)
               for n in names):
            raise ValueError("El APK autónomo contiene una entrada inesperada")
    a = payload(apkc, lambda _: True)
    if not a or a != payload(sdk, lambda _: True):
        raise ValueError("Contenido del juego sintético distinto")
    print(f"PASS Juegos autónomos: {len(a)} entradas idénticas, sin ROM ni traductor")
PY
