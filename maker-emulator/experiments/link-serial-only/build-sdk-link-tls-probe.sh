#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ ${MAKER_LINK_TLS_PROVIDER_QA:-} == 1 && $# == 1 && "$1" == /* && ! -e "$1" ]] || exit 64
: "${ANDROID_SDK_ROOT:?}" "${JAVA_HOME:?}"
out="$1"
sdk="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
tools="$ANDROID_SDK_ROOT/build-tools/35.0.0"
umask 077
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/classes" "$tmp/dex" "$tmp/src"
cp ../../player/src/main/java/com/gitsnup/mgbaandroid/DirectLan{Keys,Tls}.java LinkLabTlsTrace.java tls-probe/*.java "$tmp/src/"
# Constrain only the private probe's copy. Neither production TLS nor the
# dual-Android game APK is compiled with this single-protocol selector.
python3 - "$tmp/src/DirectLanTls.java" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text()
old='x->x.equals("TLSv1.3")||x.equals("TLSv1.2")'
assert s.count(old)==1
p.write_text(s.replace(old,'x->x.equals(LinkTlsProviderInstrumentation.protocolForProbe())'))
PY
"$JAVA_HOME/bin/javac" -source 8 -target 8 -Xlint:-options -cp "$sdk" -d "$tmp/classes" "$tmp/src/"*.java
python3 - "$tmp/classes" "$tmp/classes.jar" <<'PY'
import pathlib,sys,zipfile
root=pathlib.Path(sys.argv[1])
with zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED) as out:
    for cls in sorted(root.rglob("*.class")):
        out.write(cls,cls.relative_to(root).as_posix())
PY
"$tools/d8" --min-api 26 --lib "$sdk" --output "$tmp/dex" "$tmp/classes.jar"
test -s "$tmp/dex/classes.dex"
"$tools/aapt2" link -I "$sdk" --manifest tls-probe/AndroidManifest.xml -o "$tmp/manifest.apk"
python3 - "$tmp/manifest.apk" "$tmp/dex/classes.dex" <<'PY'
import sys,zipfile
with zipfile.ZipFile(sys.argv[1],"a",zipfile.ZIP_DEFLATED) as bundle:
    bundle.write(sys.argv[2],"classes.dex")
PY
"$tools/zipalign" -f 4 "$tmp/manifest.apk" "$tmp/aligned.apk"
"$JAVA_HOME/bin/keytool" -genkeypair -keyalg RSA -keysize 2048 -alias lab -dname CN=DisposableLinkTLS \
    -validity 1 -storetype PKCS12 -keystore "$tmp/local.p12" -storepass LocalTLSOnly >/dev/null 2>&1
"$tools/apksigner" sign --ks "$tmp/local.p12" --ks-pass pass:LocalTLSOnly --out "$tmp/signed.apk" "$tmp/aligned.apk"
"$tools/apksigner" verify "$tmp/signed.apk"
"$tools/aapt2" dump badging "$tmp/signed.apk" >"$tmp/badging"
grep -Eq "^package: name='app[.]gbamaker[.]linklabtls'.* versionName='1[.]0-lab-only'" "$tmp/badging"
"$tools/aapt2" dump permissions "$tmp/signed.apk" >"$tmp/permissions"
[[ "$(grep -c 'uses-permission' "$tmp/permissions")" == 1 ]]
grep -Fxq "uses-permission: name='android.permission.INTERNET'" "$tmp/permissions"
mkdir "$out"
cp "$tmp/signed.apk" "$out/linklab-tls.apk"
echo 'PASS Android loopback TLS provider probe compiled, dexed and signed without exporting Android keys'
