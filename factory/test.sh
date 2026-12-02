#!/usr/bin/env bash
set -Eeuo pipefail
: "${JAVA_HOME:?Falta JAVA_HOME}" "${ANDROID_HOME:?Falta ANDROID_HOME}" "${GBA2APK_FACTORY_DEPS:?Falta el directorio de ECJ, Rhino y D8}"
[[ $# == 2 || $# == 3 ]] || { echo "Uso: $0 fabrica.apk salida.apk [rom.gba]" >&2; exit 2; }
synthetic_manifest=()
if [[ -n ${GBA2APK_FACTORY_SYNTHETIC_MANIFEST:-} ]];then
  if [[ $# != 3 || ${GBA2APK_FACTORY_DETACHED:-0} != 1 || -n ${GBA2APK_FACTORY_EMIT_ONLY:-} ]];then
    echo "GBA2APK_FACTORY_SYNTHETIC_MANIFEST requiere una ROM sintética explícita, modo sin cartucho y verificación activa" >&2
    exit 2
  fi
  synthetic_manifest=(--synthetic-manifest "$(realpath -e -- "$GBA2APK_FACTORY_SYNTHETIC_MANIFEST")")
fi
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
factory=$(realpath -e "$1"); out=$(realpath -m "$2")
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
sdk="${BUILD_TOOLS_DIR:-$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)}"
unzip -p "$factory" assets/compiler.zip >"$tmp/compiler.zip"
if [[ $# == 3 ]];then rom=$(realpath -e "$3")
else rom="$tmp/demo.gba";unzip -p "$factory" assets/demo.gba >"$rom";fi
"$JAVA_HOME/bin/keytool" -genkeypair -storetype PKCS12 -keystore "$tmp/test.p12" -alias local \
  -keyalg RSA -keysize 2048 -validity 3650 -storepass android -keypass android -dname CN=GBA2APKTest >/dev/null 2>&1
cp="$GBA2APK_FACTORY_DEPS/ecj.jar:$GBA2APK_FACTORY_DEPS/rhino.jar:$GBA2APK_FACTORY_DEPS/r8.jar:$sdk/lib/apksigner.jar"
mkdir -p "$tmp/classes" "$(dirname "$out")"
"$JAVA_HOME/bin/javac" --release 8 -cp "$cp" -d "$tmp/classes" \
  "$root"/factory/src/com/gba2apk/factory/*.java "$root"/factory/tests/FactoryCli.java \
  "$root"/factory/tests/FactoryRhinoPagingProbe.java
timeout --kill-after=5s 45s "$JAVA_HOME/bin/java" -cp "$tmp/classes:$cp" com.gba2apk.factory.FactoryRhinoPagingProbe \
  "$tmp/compiler.zip" "$tmp/rhino-paging"

# A desktop JAR would hide missing APK assets by supplying its own resources.
# Retain only dependency classes, and resolve resources from the signed APK.
IFS=: read -ra jars <<< "$cp"
python3 - "$tmp" "${jars[@]}" <<'PYRES'
import sys, zipfile
from pathlib import Path
for i, jar in enumerate(sys.argv[2:]):
    with zipfile.ZipFile(jar) as src, zipfile.ZipFile(Path(sys.argv[1])/f"code-{i}.jar", "w", zipfile.ZIP_DEFLATED) as dst:
        for name in src.namelist():
            if name.endswith(".class") and name != "module-info.class":
                dst.writestr(name, src.read(name))
PYRES
runtime="$tmp/classes:$factory"
for i in "${!jars[@]}";do runtime="$runtime:$tmp/code-$i.jar";done
profile=()
if [[ -n ${GBA2APK_FACTORY_PROFILE_FILE:-} ]];then
    profile+=("$(realpath -e -- "$GBA2APK_FACTORY_PROFILE_FILE")")
fi
"$JAVA_HOME/bin/java" -Duser.language="${GBA2APK_TEST_LANGUAGE:-es}" \
  -Duser.country="${GBA2APK_TEST_COUNTRY:-US}" -cp "$runtime" \
  com.gba2apk.factory.FactoryCli "$rom" "$tmp/compiler.zip" "$tmp/test.p12" "$out" "${profile[@]}"
if [[ -n ${GBA2APK_FACTORY_EMIT_ONLY:-} ]];then exit 0;fi

digest=$(sha256sum "$rom" | cut -c1-16)
"$sdk/aapt2" dump badging "$out" | grep -E '^package|^launchable' >"$tmp/badging.txt"
grep -F "name='com.gba2apk.install.g$digest'" "$tmp/badging.txt"
grep -F "name='com.gba2apk.game.MainActivity'" "$tmp/badging.txt"
"$sdk/apksigner" verify --verbose "$out"
bash "$root/factory/check-android-package-contract.sh" "$sdk/aapt2" "$factory" "$out"
if [[ ${GBA2APK_FACTORY_DETACHED:-0} == 1 ]];then
  probe=("${synthetic_manifest[@]}")
  if [[ $# == 2 ]];then
    probe=(--synthetic)
    python3 "$root/factory/ci/check-detached-payload.py" --self-test
  fi
  python3 "$root/factory/ci/check-detached-payload.py" "$out" "$rom" "${probe[@]}"
else
  cmp "$rom" <(unzip -p "$out" assets/rom.gba)
  ! unzip -Z1 "$out" | grep -E '^lib/|\.so$'
fi
