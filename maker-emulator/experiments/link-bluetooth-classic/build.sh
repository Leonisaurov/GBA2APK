#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${JAVA_HOME:?JDK required}"
export PATH="$JAVA_HOME/bin:$PATH"
umask 077
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
if [[ "${1:-}" == --self-test && "$#" == 1 ]]; then
    javac -d "$scratch" ProbeProtocol.java ProtocolTest.java
    java -cp "$scratch" app.gbamaker.bluetoothlab.ProtocolTest
    exit
fi
[[ "$#" == 1 && "$1" == /* && ! -e "$1" ]] || { echo 'Supply a new private absolute output directory'; exit 64; }
: "${ANDROID_SDK_ROOT:?SDK required}"
out="$1"
sdk="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
bt="$ANDROID_SDK_ROOT/build-tools/35.0.0"
mkdir -m 0700 "$out"
mkdir "$scratch/classes" "$scratch/dex"
stream=../link-serial-only/stream-tls
lan=../../player/src/main/java/com/gitsnup/mgbaandroid
javac -source 8 -target 8 -cp "$sdk" -d "$scratch/classes" ClassicProbe.java ProbeProtocol.java     "$stream/StreamTlsLab.java" "$lan"/DirectLan{Keys,Tls,Wire}.java "$lan"/DirectLink{Owner,Native}.java tls-link/Classic{AndroidTls,SerialTranscript,AsyncChannel,AsyncTranscript}.java
python3 - "$scratch/classes" "$scratch/classes.jar" <<'PY'
from pathlib import Path
import sys,zipfile
p=Path(sys.argv[1])
with zipfile.ZipFile(sys.argv[2],"w") as z:
    for f in sorted(p.rglob("*.class")):z.write(f,f.relative_to(p).as_posix())
PY
"$bt/d8" --min-api 31 --lib "$sdk" --output "$scratch/dex" "$scratch/classes.jar"
manifest=AndroidManifest.xml
if [[ "${MAKER_BT_TLS_SERIAL:-0}" == 1 ]]; then
    [[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${MAKER_BT_CLASSIC_DISPOSABLE:-0}" == 1 ]] || exit 64
    sed 's/<application /<application android:debuggable="true" /' AndroidManifest.xml >"$scratch/ci-manifest.xml"
    manifest="$scratch/ci-manifest.xml"
fi
"$bt/aapt2" link -I "$sdk" --manifest "$manifest" -o "$scratch/unpacked.apk"
python3 - "$scratch/unpacked.apk" "$scratch/dex/classes.dex" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1],"a") as z:z.write(sys.argv[2],"classes.dex")
PY
"$bt/zipalign" -f 4 "$scratch/unpacked.apk" "$scratch/aligned.apk"
keytool -genkeypair -keyalg RSA -keysize 2048 -alias classic -dname CN=MakerDisposableClassicLab \
    -validity 1 -storetype PKCS12 -keystore "$scratch/lab.p12" -storepass ClassicLabOnly2026 >/dev/null 2>&1
"$bt/apksigner" sign --ks "$scratch/lab.p12" --ks-pass pass:ClassicLabOnly2026 --ks-key-alias classic \
    --out "$out/ClassicLab.apk" "$scratch/aligned.apk"
"$bt/apksigner" verify "$out/ClassicLab.apk"
"$bt/aapt2" dump permissions "$out/ClassicLab.apk" > "$scratch/permissions"
grep -F 'android.permission.BLUETOOTH_CONNECT' "$scratch/permissions"
grep -F 'android.permission.BLUETOOTH_SCAN' "$scratch/permissions"
grep -F 'android.permission.BLUETOOTH_ADVERTISE' "$scratch/permissions"
if grep -F "android.permission.INTERNET" "$scratch/permissions"; then exit 1; fi
echo 'PASS signed diagnostic APK; only the nearby-device permissions, no install/run'
