#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
python3 scripts/verify-classic-production.py
SDK="${ANDROID_SDK_ROOT:?Set ANDROID_SDK_ROOT}"
UPSTREAM="${MGBA_ANDROID_SRC:?Set MGBA_ANDROID_SRC to exact pinned checkout}"
ABI_LIBS="${PLAYER_LIBRARIES:?Set PLAYER_LIBRARIES to directory with ABI/libmain.so}"
BT="$SDK/build-tools/35.0.0"
ANDROID_JAR="$SDK/platforms/android-35/android.jar"
APK_SIG="$BT/lib/apksigner.jar"
JAVA="${JAVA_BIN:-java}"
KEY="${MAKER_KEYSTORE:?Specify a stable keystore outside the source tree}"
export MAKER_KEY_PASS="${MAKER_KEY_PASS:?Set the keystore/key password in the environment}"
KEY_ALIAS="${MAKER_KEY_ALIAS:-maker}"
WORK="${BUILD_DIR:-$ROOT/build/manual}"
mkdir -p "$WORK"/{player-classes,maker-classes,player-dex,maker-dex,assets-maker,assets-player,empty-libs}
rm -f "$WORK"/{player-unsigned.apk,maker-unsigned.apk,maker-aligned.apk,GBA2APK-Maker.apk}
javac(){
  "$JAVA" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 "$@"
}
dex(){
  "$JAVA" -cp "$BT/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib "$ANDROID_JAR" --output "$1" "${@:2}"
}
mapfile -d '' PLAYER < <(find player/src/main/java shared/src/main/java -name '*.java' -print0)
mapfile -d '' MAKER < <(find maker/src/main/java shared/src/main/java -name '*.java' -print0)
javac -cp "$ANDROID_JAR" -d "$WORK/player-classes" "${PLAYER[@]}"
mapfile -d '' PC < <(find "$WORK/player-classes" -name '*.class' -print0)
dex "$WORK/player-dex" "${PC[@]}"
"$BT/aapt2" compile --dir player/src/main/res -o "$WORK/player-res.zip"
"$BT/aapt2" link --manifest player/src/main/AndroidManifest.xml --min-sdk-version 26 --target-sdk-version 34 \
    -I "$ANDROID_JAR" -R "$WORK/player-res.zip" -o "$WORK/player-unsigned.apk"
# Open source provenance remains available from each player's APK and README.
cp "$UPSTREAM/LICENSE" "$WORK/assets-player/mGBA-LICENSE.txt"
cp NOTICE.txt "$WORK/assets-player/SOURCE-NOTICE.txt"
test -f "$ABI_LIBS/arm64-v8a/libmain.so"
python3 scripts/zip-append.py "$WORK/player-unsigned.apk" "$WORK/player-dex" "$ABI_LIBS" "$WORK/assets-player"
cp "$WORK/player-unsigned.apk" "$WORK/assets-maker/player.apk"
cp -a maker/src/main/assets/. "$WORK/assets-maker/"
cp NOTICE.txt "$WORK/assets-maker/SOURCE-NOTICE.txt"
cp licenses/APACHE-2.0.txt "$WORK/assets-maker/APKSIG-LICENSE.txt"
# The SDK apksigner.jar includes its apksig API, whose same code runs on Android.
javac -cp "$ANDROID_JAR:$APK_SIG" -d "$WORK/maker-classes" "${MAKER[@]}"
mapfile -d '' MC < <(find "$WORK/maker-classes" -name '*.class' -print0)
# Drop desktop CLI classes and retain the pure apksig Java package.
python3 - "$APK_SIG" "$WORK/apksig.jar" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1]) as src, zipfile.ZipFile(sys.argv[2], 'w', zipfile.ZIP_DEFLATED) as out:
    for name in src.namelist():
        if name.startswith("com/android/apksig/") and not name.endswith("/"):
            out.writestr(name, src.read(name))
PY
dex "$WORK/maker-dex" "${MC[@]}" "$WORK/apksig.jar"
"$BT/aapt2" compile --dir maker/src/main/res -o "$WORK/maker-res.zip"
"$BT/aapt2" link --manifest maker/src/main/AndroidManifest.xml --rename-manifest-package app.gbamaker.maker \
    --min-sdk-version 26 --target-sdk-version 35 \
    -I "$ANDROID_JAR" -R "$WORK/maker-res.zip" -o "$WORK/maker-unsigned.apk"
python3 scripts/zip-append.py "$WORK/maker-unsigned.apk" "$WORK/maker-dex" "$WORK/empty-libs" "$WORK/assets-maker"
"$BT/zipalign" -f 4 "$WORK/maker-unsigned.apk" "$WORK/maker-aligned.apk"
"$JAVA" -jar "$APK_SIG" sign --ks "$KEY" --ks-key-alias "$KEY_ALIAS" --ks-pass env:MAKER_KEY_PASS \
    --key-pass env:MAKER_KEY_PASS --v1-signing-enabled false --v2-signing-enabled true \
    --v3-signing-enabled false --v4-signing-enabled false --out "$WORK/GBA2APK-Maker.apk" "$WORK/maker-aligned.apk"
"$JAVA" -jar "$APK_SIG" verify --verbose "$WORK/GBA2APK-Maker.apk"
"$BT/zipalign" -c 4 "$WORK/GBA2APK-Maker.apk"
"$BT/aapt2" dump badging "$WORK/GBA2APK-Maker.apk" | grep -E 'package:|launchable-activity:|sdkVersion:|targetSdkVersion:'
python3 scripts/verify-classic-production.py --apk "$BT/aapt2" "$WORK/GBA2APK-Maker.apk" "$WORK/player-unsigned.apk"
printf 'Maker: %s\n' "$WORK/GBA2APK-Maker.apk"
