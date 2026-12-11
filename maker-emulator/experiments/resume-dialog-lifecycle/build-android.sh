#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
out="${1:?Use a path in the disposable runner directory}"
[[ "$out" = /* && ! -e "$out" ]] || exit 2
jdk="${JAVA_HOME:?Set JAVA_HOME}/bin"
sdk="${ANDROID_HOME:?Set ANDROID_HOME}"
bt="$sdk/build-tools/35.0.0"
jar="$sdk/platforms/android-35/android.jar"
keytool="$jdk/keytool"
[[ -x "$keytool" ]] || keytool="$(command -v keytool)"
work="$(mktemp -d "${TMPDIR:-/tmp}/maker-resume-ui-apk.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT
mkdir -p "$work"/{classes,dex}
export TMPDIR="$work" JAVA_TOOL_OPTIONS="-XX:-UsePerfData -Djava.io.tmpdir=$work"
mapfile -d '' sources < <(find src android-src -name '*.java' -print0)
"$jdk/javac" -source 8 -target 8 -cp "$jar" -d "$work/classes" "${sources[@]}"
mapfile -d '' classes < <(find "$work/classes" -name '*.class' -print0)
"$jdk/java" -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 26 \
    --lib "$jar" --output "$work/dex" "${classes[@]}"
"$bt/aapt2" link --manifest AndroidManifest.xml --min-sdk-version 26 --target-sdk-version 34 \
    -I "$jar" -o "$work/unsigned.apk"
python3 - "$work/unsigned.apk" "$work/dex" <<'PY'
from pathlib import Path
import sys,zipfile
with zipfile.ZipFile(sys.argv[1],'a',zipfile.ZIP_DEFLATED) as apk:
    for dex in sorted(Path(sys.argv[2]).glob('classes*.dex')):
        apk.write(dex,dex.name)
PY
"$bt/zipalign" -f -P 16 4 "$work/unsigned.apk" "$work/aligned.apk"
export RESUME_LAB_PASS="$(python3 -c 'import secrets; print(secrets.token_hex(24))')"
"$keytool" -genkeypair -keyalg RSA -keysize 2048 -alias lab -dname CN=MakerResumeUiLab \
    -validity 1 -storetype PKCS12 -keystore "$work/ephemeral.p12" -storepass:env RESUME_LAB_PASS -noprompt
"$jdk/java" -jar "$bt/lib/apksigner.jar" sign --ks "$work/ephemeral.p12" --ks-key-alias lab \
    --ks-pass env:RESUME_LAB_PASS --v4-signing-enabled false --out "$out" "$work/aligned.apk"
"$jdk/java" -jar "$bt/lib/apksigner.jar" verify "$out"
python3 - "$out" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as apk:
    names=set(apk.namelist())
assert 'AndroidManifest.xml' in names and 'classes.dex' in names
assert all(n.startswith('META-INF/') or (n.startswith('classes') and n.endswith('.dex')) or
           n in ('AndroidManifest.xml','resources.arsc') for n in names), names
print('PASS signed synthetic application, no asset/native libraries packaged')
PY
