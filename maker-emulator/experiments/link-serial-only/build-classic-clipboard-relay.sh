#!/usr/bin/env bash
# Build a standalone, disposable clipboard relay APK, never a release APK.
set -euo pipefail
cd "$(dirname "$0")"
[[ ${MAKER_BT_CLASSIC_DISPOSABLE:-} == 1 && ${RUNNER_ENVIRONMENT:-} == github-hosted && $# == 1 && "$1" == /* && ! -e "$1" ]] || exit 64
: "${ANDROID_SDK_ROOT:?}" "${JAVA_HOME:?}"
out="$1"
sdk="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
tools="$ANDROID_SDK_ROOT/build-tools/35.0.0"
umask 077
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/classes" "$tmp/dex"
"$JAVA_HOME/bin/javac" -source 8 -target 8 -Xlint:-options -cp "$sdk" -d "$tmp/classes" classic-clipboard-lab/*.java
python3 - "$tmp/classes" "$tmp/classes.jar" <<'PY'
import pathlib,sys,zipfile
root=pathlib.Path(sys.argv[1])
with zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED) as out:
    for cls in sorted(root.rglob("*.class")):
        out.write(cls,cls.relative_to(root).as_posix())
PY
"$tools/d8" --min-api 26 --lib "$sdk" --output "$tmp/dex" "$tmp/classes.jar"
test -s "$tmp/dex/classes.dex"
"$tools/aapt2" link -I "$sdk" --manifest classic-clipboard-lab/AndroidManifest.xml -o "$tmp/manifest.apk"
python3 - "$tmp/manifest.apk" "$tmp/dex/classes.dex" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1],"a",zipfile.ZIP_DEFLATED) as bundle:
    bundle.write(sys.argv[2],"classes.dex")
PY
"$tools/zipalign" -f 4 "$tmp/manifest.apk" "$tmp/aligned.apk"
"${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias lab -dname CN=DisposableClipboardRelay \
    -validity 1 -storetype PKCS12 -keystore "$tmp/local.p12" -storepass LocalHelperOnly >/dev/null 2>&1
"$tools/apksigner" sign --ks "$tmp/local.p12" --ks-pass pass:LocalHelperOnly --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify "$tmp/signed.apk"
"$tools/aapt2" dump badging "$tmp/signed.apk" >"$tmp/badging"
grep -Eq "^package: name='app[.]gbamaker[.]classicclipboardlab'.* versionName='1-lab'" "$tmp/badging"
"$tools/aapt2" dump permissions "$tmp/signed.apk" >"$tmp/permissions"
! grep -q 'uses-permission' "$tmp/permissions"
mkdir "$out"
cp "$tmp/signed.apk" "$out/classic-clipboard-relay.apk"
echo 'PASS lab-only Android clipboard relay compiled, D8 dexed, and separately signed'
