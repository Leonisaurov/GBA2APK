#!/usr/bin/env bash
# Include only the three generated fixture inputs and not the other staging files.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
w="$(realpath "$1")"
sdk="${ANDROID_HOME:-${ANDROID_SDK_ROOT:?Set Android SDK}}"
j="${JAVA_HOME:+$JAVA_HOME/bin/}java"
jc="${JAVA_HOME:+$JAVA_HOME/bin/}javac"
bt="$sdk/build-tools/35.0.0"
jar="$sdk/platforms/android-35/android.jar"
[[ -f "$w/test-signer.p12" && ! -e "$w/downloads-helper.apk" ]]
mkdir "$w/stage-c" "$w/stage-d"
"$jc" -source 8 -target 8 -cp "$jar" -d "$w/stage-c" StageDownloads.java
mapfile -d '' cs < <(find "$w/stage-c" -name '*.class' -print0)
"$j" -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --min-api 29 --lib "$jar" --output "$w/stage-d" "${cs[@]}"
"$bt/aapt2" link --manifest StageDownloadsManifest.xml -I "$jar" -o "$w/stage-unsigned.apk"
PYTHONDONTWRITEBYTECODE=1 python3 - "$w" <<'PY'
from pathlib import Path
import sys,zipfile
import smoke
w=Path(sys.argv[1]); smoke.check_staging(w)
with zipfile.ZipFile(w/'stage-unsigned.apk','a',zipfile.ZIP_DEFLATED) as apk:
    apk.write(w/'stage-d/classes.dex','classes.dex')
    for name in smoke.AUTHORED:
        apk.write(w/'inputs'/name,'assets/'+name)
PY
"$bt/zipalign" -f 4 "$w/stage-unsigned.apk" "$w/stage-aligned.apk"
"$j" -jar "$bt/lib/apksigner.jar" sign --ks "$w/test-signer.p12" --ks-key-alias lab \
    --ks-pass pass:synthetic-lab-only --v1-signing-enabled false --v2-signing-enabled true \
    --out "$w/downloads-helper.apk" "$w/stage-aligned.apk"
"$j" -jar "$bt/lib/apksigner.jar" verify "$w/downloads-helper.apk"
test -z "$("$bt/aapt2" dump permissions "$w/downloads-helper.apk" | grep 'uses-permission:' || true)"
echo "PASS no-permission MediaStore helper built with exactly three authored inputs"
