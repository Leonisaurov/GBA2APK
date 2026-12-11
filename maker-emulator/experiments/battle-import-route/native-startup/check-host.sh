#!/usr/bin/env bash
# No Android/NDK, no network; supplied APK must be the exact public release.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
stock="$(realpath "$1")"
src="$(realpath ../../maker/src/main/java/app/gbamaker/maker)"
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/inputs"
JAVA="${JAVA_BIN:-java}"
export PYTHONDONTWRITEBYTECODE=1 JAVA_TOOL_OPTIONS=-XX:-UsePerfData
python3 native-startup/payload.py "$stock" "$tmp/libmain.so"
python3 fixtures.py "$tmp/inputs"
# Reuse the stock binary manifest and its own library for the packaging
# proof only. The actual Android startup recipe builds its dedicated DEX.
python3 - "$stock" "$tmp" <<'PY'
import sys,zipfile
from pathlib import Path
from fixtures import finish_policy
tmp=Path(sys.argv[2])
with zipfile.ZipFile(sys.argv[1]) as apk:
    tpl=tmp/'template.apk'
    tpl.write_bytes(apk.read('assets/player.apk'))
finish_policy(tmp/'inputs',tpl)
PY
"$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -h "$tmp" -d "$tmp" \
    native-startup/DirectActivity.java FixtureHost.java "$src"/{TemplateApk,PrivateBattleImport,PrivateBattleBps,BattleImportRoute,BpsPatch,PackageId}.java
h="$tmp/com_gitsnup_mgbaandroid_DirectActivity.h"
grep -Fq 'Signature: (Ljava/lang/String;)J' "$h"
grep -Fq 'Signature: (JI[I)I' "$h"
grep -Fq 'Signature: (J)V' "$h"
"$JAVA" -cp "$tmp" app.gbamaker.maker.FixtureHost "$tmp"
python3 - "$tmp" <<'PY'
from pathlib import Path
import sys,zipfile
w=Path(sys.argv[1]); name='lib/x86_64/libmain.so'
with zipfile.ZipFile(w/'host-check.apk') as apk:
    assert apk.read(name)==(w/'libmain.so').read_bytes()
    assert apk.read('assets/private-battle.cap')==(w/'inputs/expected.profile').read_bytes()
    assert 'assets/coop-profile.v1' not in apk.namelist()
    assert apk.getinfo(name).compress_type==zipfile.ZIP_DEFLATED
print('PASS real Maker materializer preserved stock x86_64 JNI bytes and exact synthetic capability')
PY
