#!/usr/bin/env bash
# Compile unchanged production presence code + disposable plain Android UI; no Player/native/ROM.
set -euo pipefail
cd "$(dirname "$0")"
[[ ${MAKER_LINK_MINIMAL_PRESENCE_QA:-} == 1 && $# == 1 && "$1" == /* && ! -e "$1" ]] || exit 64
: "${ANDROID_SDK_ROOT:?}" "${JAVA_HOME:?}"
export PATH="$JAVA_HOME/bin:$PATH"
out="$1"
sdk="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
tools="$ANDROID_SDK_ROOT/build-tools/35.0.0"
umask 077
tmp="$(mktemp -d "${RUNNER_TEMP:-/tmp}/maker-presence-probe.XXXXXXXX")"
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/classes" "$tmp/dex" "$tmp/src"
for name in DirectLanPresencePanel DirectLanRequest LanPresence DirectLanTls; do
    cp "../../player/src/main/java/com/gitsnup/mgbaandroid/$name.java" "$tmp/src/"
done
cp presence-probe/*.java "$tmp/src/"
python3 -B instrument-sdk-minimal-presence.py "$tmp/src/DirectLanPresencePanel.java" "$tmp/src/DirectLanRequest.java"
"$JAVA_HOME/bin/javac" -source 8 -target 8 -Xlint:-options -cp "$sdk" -d "$tmp/classes" "$tmp/src/"*.java
python3 - "$tmp/classes" "$tmp/classes.jar" <<'PY'
import pathlib,sys,zipfile
root=pathlib.Path(sys.argv[1])
with zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED) as out:
    for item in root.rglob("*.class"):out.write(item,item.relative_to(root).as_posix())
PY
"$tools/d8" --min-api 33 --lib "$sdk" --output "$tmp/dex" "$tmp/classes.jar"
"$tools/aapt2" link -I "$sdk" --manifest presence-probe/AndroidManifest.xml -o "$tmp/uncompressed.apk"
python3 - "$tmp/uncompressed.apk" "$tmp/dex/classes.dex" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1],"a") as archive:
    archive.write(sys.argv[2],"classes.dex")
    assert not any(n.startswith(("assets/","lib/")) for n in archive.namelist())
PY
"$tools/zipalign" -f 4 "$tmp/uncompressed.apk" "$tmp/aligned.apk"
"${KEYTOOL:-$JAVA_HOME/bin/keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias lab -dname CN=DisposablePresenceProbe \
    -validity 1 -storetype PKCS12 -keystore "$tmp/local.p12" -storepass DisposableProbeOnly >/dev/null 2>&1
mkdir "$out"
"$tools/apksigner" sign --ks "$tmp/local.p12" --ks-pass pass:DisposableProbeOnly --out "$out/presence-probe.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify "$out/presence-probe.apk"
echo 'PASS Android 35 presence probe compiles production protocol and UI with disposable phase markers; signed, no ROM/assets/native libraries'
