#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_SDK_ROOT:?}" "${JAVA_HOME:?}"
sdk="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
umask 077
tmp="$(mktemp -d)"
trap 'rm -rf -- "$tmp"' EXIT
cp ../../player/src/main/java/com/gitsnup/mgbaandroid/DirectLan{Keys,Tls}.java \
   LinkLabTlsTrace.java LinkTlsProbeSoftwareTest.java tls-probe/{LinkTlsProbeCertificate,EcProbeKeyManager}.java "$tmp/"
python3 - "$tmp/DirectLanTls.java" <<'PY'
from pathlib import Path
import sys
p=Path(sys.argv[1]);s=p.read_text()
old='x->x.equals("TLSv1.3")||x.equals("TLSv1.2")'
assert s.count(old)==1
p.write_text(s.replace(old,'x->x.equals(LinkTlsProbeSoftwareTest.protocol)'))
PY
"$JAVA_HOME/bin/javac" -source 8 -target 8 -Xlint:-options -cp "$sdk" -d "$tmp" "$tmp/"*.java
timeout 35 "$JAVA_HOME/bin/java" -cp "$tmp:$sdk" com.gitsnup.mgbaandroid.LinkTlsProbeSoftwareTest
