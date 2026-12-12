#!/usr/bin/env bash
# Compiles the tracked candidate sources in place, never an altered staging overlay.
set -euo pipefail
cd "$(dirname "$0")"
top="$(git rev-parse --show-toplevel)"
: "${ANDROID_SDK35_DIR:?Set official SDK35 platform directory}"
jar="$ANDROID_SDK35_DIR/android.jar"
test -s "$jar"
grep -Eq '^AndroidVersion.ApiLevel[[:space:]]*=[[:space:]]*35$' "$ANDROID_SDK35_DIR/source.properties"
test "$(git -C "$top" rev-parse HEAD^^^^^{tree})" = 79dc86051689f54211d3b2aeb4176d350fd7de4a
# Check all Player/shared sources equal the parent candidate. Compilation uses
# those exact files (not copies modified by the instrumentation test).
test -z "$(git -C "$top" diff --name-only HEAD^ -- maker-emulator/player maker-emulator/shared)"
umask 077
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/classes"
mapfile -d '' -t src < <(find "$top/maker-emulator/player/src/main/java" "$top/maker-emulator/shared/src/main/java" -type f -name '*.java' -print0)
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
cp="$jar"
if [[ -n ${ANDROID_SDK35_BUILD_TOOLS:-} ]]; then cp="$cp:$ANDROID_SDK35_BUILD_TOOLS/lib/apksigner.jar"; fi
if command -v "${j}javac" >/dev/null; then
  "${j}javac" -source 8 -target 8 -cp "$cp" -d "$tmp/classes" "${src[@]}" GamepadInputProbe.java
else
  "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$cp" -d "$tmp/classes" "${src[@]}" GamepadInputProbe.java
fi
test -z "$(git -C "$top" diff --name-only HEAD^ -- maker-emulator/player maker-emulator/shared)"
test -s "$tmp/classes/com/gitsnup/mgbaandroid/DirectActivity.class"
test -s "$tmp/classes/com/gitsnup/mgbaandroid/GamepadInputProbe.class"
echo 'PASS exact checked-in Player/shared + Android SDK35 gamepad input probe'
if (($# == 0)); then exit 0; fi
[[ $# == 1 && $1 == /* && ! -e $1 && ${MAKER_GAMEPAD_QA:-0} == 1 ]] || exit 64
: "${ANDROID_SDK35_BUILD_TOOLS:?Set API 35 build-tools directory}"
bt="$ANDROID_SDK35_BUILD_TOOLS"
mkdir "$tmp/dex"
cat > "$tmp/manifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.gbamaker.gamepadinputlab">
    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
    <application android:allowBackup="false" android:extractNativeLibs="true" android:theme="@android:style/Theme.NoTitleBar.Fullscreen">
        <activity android:name="com.gitsnup.mgbaandroid.DirectActivity" android:exported="false" android:screenOrientation="sensorLandscape"/>
    </application>
    <instrumentation android:name="com.gitsnup.mgbaandroid.GamepadInputProbe" android:targetPackage="app.gbamaker.gamepadinputlab"/>
</manifest>
XML
python3 - "$tmp/classes" "$tmp/classes.jar" <<'PY'
from pathlib import Path
import sys,zipfile
classes=Path(sys.argv[1])
with zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED) as out:
    for p in sorted(classes.rglob('*.class')):
        out.write(p,p.relative_to(classes).as_posix())
PY
"$bt/d8" --min-api 26 --lib "$jar" --output "$tmp/dex" "$tmp/classes.jar"
"$bt/aapt2" link -I "$jar" --manifest "$tmp/manifest.xml" -o "$tmp/unsigned.apk"
native="${PLAYER_LIBRARIES:?}/x86_64/libmain.so"
test -s "$native"
python3 - "$tmp/unsigned.apk" "$tmp/dex/classes.dex" "$native" <<'PYAPK'
import sys,struct,zipfile
cart=bytearray(512)
struct.pack_into("<I",cart,0,0xea00002e)
struct.pack_into("<I",cart,0xc0,0xeafffffe)
cart[0xa0:0xac]=b"QA GAMEPAD  "
cart[0xac:0xb0]=b"QAPA"
cart[0xb0:0xb2]=b"00"
cart[0xb2]=0x96
cart[0xbc]=1
cart[0xbd]=(-0x19-sum(cart[0xa0:0xbd]))&255
assert len(cart)==512 and (sum(cart[0xa0:0xbe])+0x19)%256==0
with zipfile.ZipFile(sys.argv[1],'a',zipfile.ZIP_DEFLATED) as out:
    out.write(sys.argv[2],'classes.dex')
    out.write(sys.argv[3],'lib/x86_64/libmain.so')
    out.writestr('assets/game.gba',cart)
PYAPK
"$bt/zipalign" -f 4 "$tmp/unsigned.apk" "$tmp/aligned.apk"
python3 -c 'import secrets; print(secrets.token_hex(32))' > "$tmp/key.pass"
"${j}keytool" -genkeypair -keyalg RSA -keysize 2048 -alias lab -dname CN=EphemeralGamepadLab \
    -validity 1 -storetype PKCS12 -keystore "$tmp/key.p12" -storepass:file "$tmp/key.pass" >/dev/null 2>&1
"$bt/apksigner" sign --ks "$tmp/key.p12" --ks-pass "file:$tmp/key.pass" --out "$tmp/lab.apk" "$tmp/aligned.apk"
"$bt/apksigner" verify "$tmp/lab.apk"
badging="$("$bt/aapt2" dump badging "$tmp/lab.apk")"
grep -Fq "package: name='app.gbamaker.gamepadinputlab'" <<<"$badging"
grep -Fq "native-code: 'x86_64'" <<<"$badging"
if grep -Eq "^uses-permission: name='android.permission.INTERNET'" <<<"$badging"; then exit 65; fi
cp "$tmp/lab.apk" "$1"
echo 'PASS disposable lab APK: authored fixture, native mGBA, no Internet permission or release signer'
