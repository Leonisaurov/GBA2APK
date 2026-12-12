#!/usr/bin/env bash
# Compiles the tracked candidate sources in place, never an altered staging overlay.
set -euo pipefail
cd "$(dirname "$0")"
top="$(git rev-parse --show-toplevel)"
: "${ANDROID_SDK35_DIR:?Set official SDK35 platform directory}"
jar="$ANDROID_SDK35_DIR/android.jar"
test -s "$jar"
grep -Eq '^AndroidVersion.ApiLevel[[:space:]]*=[[:space:]]*35$' "$ANDROID_SDK35_DIR/source.properties"
owner="$top/maker-emulator/player/src/main/java/com/gitsnup/mgbaandroid/DirectLanPanel.java"
expected='0569f347570717b863ca9d27b1cee262b25128a7'
test "$(git hash-object "$owner")" = "$expected"
test "$(git -C "$top" rev-parse "HEAD:${owner#"$top/"}")" = "$expected"
umask 077
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/classes"
mapfile -d '' -t src < <(find "$top/maker-emulator/player/src/main/java" "$top/maker-emulator/shared/src/main/java" -type f -name '*.java' -print0)
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null; then
  "${j}javac" -source 8 -target 8 -cp "$jar" -d "$tmp/classes" "${src[@]}" ExactStatusHandoffProbe.java
else
  "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$jar" -d "$tmp/classes" "${src[@]}" ExactStatusHandoffProbe.java
fi
test "$(git hash-object "$owner")" = "$expected"
test -s "$tmp/classes/com/gitsnup/mgbaandroid/DirectLanPanel.class"
test -s "$tmp/classes/com/gitsnup/mgbaandroid/ExactStatusHandoffProbe.class"
echo 'PASS exact checked-in DirectLanPanel + Android SDK35 instrumentation source'
if (($# == 0)); then exit 0; fi
[[ $# == 1 && $1 == /* && ! -e $1 && ${MAKER_EXACT_STATUS_QA:-0} == 1 ]] || exit 64
: "${ANDROID_SDK35_BUILD_TOOLS:?Set API 35 build-tools directory}"
bt="$ANDROID_SDK35_BUILD_TOOLS"
mkdir "$tmp/dex"
cat > "$tmp/manifest.xml" <<'XML'
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="app.gbamaker.exactlanstatuslab">
    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>
    <application android:theme="@android:style/Theme.Material.Light.NoActionBar">
        <activity android:name="com.gitsnup.mgbaandroid.ExactStatusHandoffProbe$Host" android:exported="false" android:launchMode="singleTask"/>
    </application>
    <instrumentation android:name="com.gitsnup.mgbaandroid.ExactStatusHandoffProbe" android:targetPackage="app.gbamaker.exactlanstatuslab"/>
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
python3 - "$tmp/unsigned.apk" "$tmp/dex/classes.dex" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1],'a',zipfile.ZIP_DEFLATED) as out:
    out.write(sys.argv[2],'classes.dex')
PY
"$bt/zipalign" -f 4 "$tmp/unsigned.apk" "$tmp/aligned.apk"
python3 -c 'import secrets; print(secrets.token_hex(32))' > "$tmp/key.pass"
"${j}keytool" -genkeypair -keyalg RSA -keysize 2048 -alias lab -dname CN=EphemeralExactStatusLab \
    -validity 1 -storetype PKCS12 -keystore "$tmp/key.p12" -storepass:file "$tmp/key.pass" >/dev/null 2>&1
"$bt/apksigner" sign --ks "$tmp/key.p12" --ks-pass "file:$tmp/key.pass" --out "$tmp/lab.apk" "$tmp/aligned.apk"
"$bt/apksigner" verify "$tmp/lab.apk"
badging="$("$bt/aapt2" dump badging "$tmp/lab.apk")"
grep -Fq "package: name='app.gbamaker.exactlanstatuslab'" <<<"$badging"
if grep -Eq "^native-code:|^uses-permission: name='android.permission.INTERNET'" <<<"$badging"; then exit 65; fi
cp "$tmp/lab.apk" "$1"
echo 'PASS disposable lab APK: no network permission, ROM, native libraries or release signer'
