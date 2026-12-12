#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ${GITHUB_ACTIONS:-} == true &&
   ${GITHUB_REPOSITORY:-} == Leonisaurov/GBA2APK &&
   ${GITHUB_REF:-} == refs/heads/maker-ereader-jni-lab ]] || exit 64
: "${GITHUB_SHA:?}" "${NATIVE_OUT:?}" "${ANDROID_SDK_ROOT:?}"
[[ $(git rev-parse HEAD) == "$GITHUB_SHA" ]]
[[ $# == 1 && $1 == emulator-5558 ]]
unset ADB_SERVER_SOCKET ANDROID_ADB_SERVER_ADDRESS ANDROID_ADB_SERVER_PORT
adb=(adb -P 5037 -s "$1")
[[ $(timeout 5 "${adb[@]}" shell getprop ro.kernel.qemu | tr -d '\r') == 1 ]]
umask 077
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
src="$NATIVE_OUT/upstream"
core="$NATIVE_OUT/object-x86_64/mgba"
# Fresh build-native.sh stages the checked tarball plus the tracked Player patch.
printf '%s  %s\n' '0111db2635d2c7c0756181a089f0b0ebc37bc69350bbf689a7ffd8dd0a73261b' "$NATIVE_OUT/mgba.tar.gz" | sha256sum -c -
test -s "$core/libmgba.a"
export ANDROID_SDK35_DIR="$ANDROID_SDK_ROOT/platforms/android-35"
jar="$ANDROID_SDK35_DIR/android.jar"
ndk="$ANDROID_SDK_ROOT/ndk/28.1.13356709/toolchains/llvm/prebuilt/linux-x86_64/bin"
player=../../player
mkdir -p "$tmp/dex/lib/x86_64" "$tmp/dex/assets"
cp "$player/native/direct.c" native/ereader-lab-owner.h direct-lab/{queue-only,scan-witness}.inc "$tmp/"
python3 -B direct-lab/stage.py "$tmp/direct.c"
printf '\n#include "scan-witness.inc"\n' >> "$tmp/direct.c"
cp "$src/src/gba/cart/ereader.c" "$tmp/hardened.c"
patch --silent "$tmp/hardened.c" < mgba-reader-bounds.patch
native="$player/native"
"$ndk/x86_64-linux-android29-clang" -shared -fPIC -O2 -std=gnu11 -D_GNU_SOURCE \
  -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -DMAKER_LINK -DMAKER_COOP \
  -DEREADER_ACTIVITY_LAB -I"$native" -I"$src/include" -I"$core/include" "$tmp/direct.c" \
  "$native"/{direct_link,direct_link_jni,direct_jni,direct_audio_jni,direct_solar_jni,direct_rumble_jni,direct_battery_jni}.c \
  "$tmp/hardened.c" "$core/libmgba.a" -llog -lz -ldl -lm -Wl,-z,max-page-size=16384 \
  -o "$tmp/dex/lib/x86_64/libmain.so"
"$ndk/llvm-readelf" -lW "$tmp/dex/lib/x86_64/libmain.so" |
  awk '$1=="LOAD" {seen++; if($NF!="0x4000") bad++} END{exit(!seen || bad)}'
bash activity-lab/check-sdk.sh "$tmp"
python3 -B direct-lab/cart-fixtures.py "$tmp"
cp "$tmp/reader.gba" "$tmp/dex/assets/game.gba"
pkg=app.gbamaker.ereaderactivitylab
probe=com.gitsnup.mgbaandroid.ReaderPlayerProbe
python3 - "$player/src/main/AndroidManifest.xml" "$tmp/manifest.xml" "$tmp/classes" "$tmp/classes.jar" "$pkg" "$probe" <<'PY'
from pathlib import Path
import sys
import zipfile
src, dest, classes, archive, pkg, probe = sys.argv[1:]
manifest=Path(src).read_text()
old='package="app.gbamaker.game.g0000000000000000"'
assert manifest.count(old)==1 and '<uses-sdk' not in manifest and '<instrumentation' not in manifest
manifest=manifest.replace(old, f'package="{pkg}"').replace('<application ',
    '<uses-sdk android:minSdkVersion="29" android:targetSdkVersion="35"/>\n    <application android:debuggable="true" ',1)
manifest=manifest.replace('</manifest>',f'    <instrumentation android:name="{probe}" android:targetPackage="{pkg}"/>\n</manifest>')
Path(dest).write_text(manifest)
root=Path(classes)
with zipfile.ZipFile(archive,"w",zipfile.ZIP_DEFLATED) as out:
    for item in sorted(root.rglob("*.class")):
        out.write(item,item.relative_to(root).as_posix())
PY
d8 --min-api 29 --lib "$jar" --output "$tmp/dex" "$tmp/classes.jar"
aapt2 compile --dir "$player/src/main/res" -o "$tmp/res.zip"
aapt2 link -I "$jar" --manifest "$tmp/manifest.xml" -o "$tmp/unsigned.apk" "$tmp/res.zip"
(cd "$tmp/dex"; zip -q "$tmp/unsigned.apk" classes.dex assets/game.gba; zip -q -0 "$tmp/unsigned.apk" lib/x86_64/libmain.so)
zipalign -P 16 -f 4 "$tmp/unsigned.apk" "$tmp/aligned.apk"
openssl rand -hex 32 > "$tmp/password"
keytool -genkeypair -keyalg RSA -keysize 2048 -alias readerqa -dname CN=DisposableReaderPlayer \
  -validity 1 -storetype PKCS12 -keystore "$tmp/throwaway.p12" -storepass:file "$tmp/password" >/dev/null 2>&1
apksigner sign --ks "$tmp/throwaway.p12" --ks-pass "file:$tmp/password" --out "$tmp/test.apk" "$tmp/aligned.apk"
rm -f -- "$tmp/throwaway.p12" "$tmp/password"
apksigner verify "$tmp/test.apk"
timeout 30 "${adb[@]}" install "$tmp/test.apk"
timeout 40 "${adb[@]}" shell am instrument -w -r "$pkg/$probe" | tr -d '\r' | tee "$tmp/result"
[[ $(grep -Fxc 'INSTRUMENTATION_RESULT: maker_reader_activity=EREADER_DIRECT_ACTIVITY_ACTIVE_SCAN_OK' "$tmp/result") == 1 ]]
[[ $(grep -Fxc 'INSTRUMENTATION_RESULT: maker_reader_retirement=EREADER_DIRECT_ACTIVITY_RETIRED_STREAM_OK' "$tmp/result") == 1 ]]
[[ $(grep -Fxc 'INSTRUMENTATION_CODE: -1' "$tmp/result") == 1 ]]
