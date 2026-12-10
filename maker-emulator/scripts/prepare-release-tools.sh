#!/usr/bin/env bash
set -euo pipefail
dir="${1:?tool output directory needed}"
mkdir -m 0700 "$dir"
cd "$dir"
curl -fsSL --retry 3 https://go.dev/dl/go1.26.11.linux-amd64.tar.gz -o go.tar.gz
printf '%s\n' '9849f4e04ee35303714e34fbc3ac8ab44ea3e448a95aa182f91e3b9b79c710ec  go.tar.gz' | sha256sum -c -
tar -xzf go.tar.gz
curl -fsSL --retry 3 https://codeload.github.com/Leonisaurov/apkc/tar.gz/e7bfd01bdd76f829fe6a714dabb0749298efb629 -o apkc.tar.gz
printf '%s\n' '4171e36d6277399c862d4c0beb028af7ca9e90cc15e99270398de36fb8f5ed64  apkc.tar.gz' | sha256sum -c -
mkdir apkc-src
tar -xf apkc.tar.gz -C apkc-src --strip-components=1
(cd apkc-src && GOTOOLCHAIN=local ../go/bin/go build -mod=readonly -trimpath -buildvcs=false -o ../apkc .)
python3 - "${ANDROID_SDK_ROOT:?}/build-tools/35.0.0/lib/apksigner.jar" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as src, zipfile.ZipFile('apksig.jar', 'w', zipfile.ZIP_DEFLATED) as out:
    for name in sorted(src.namelist()):
        if name.startswith('com/android/apksig/') and not name.endswith('/'):
            out.writestr(name, src.read(name))
    if not out.namelist():
        raise SystemExit('Missing apksig classes')
PY
