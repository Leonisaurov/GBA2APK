#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
python3 scripts/verify-classic-production.py
W="${APKC_BUILD_DIR:-$ROOT/build/apkc-runs}"
if [ -e "$W" ]; then
  if [ "$W" != "$ROOT/build/apkc-runs" ] || [ ! -f "$W/.maker-apkc-output" ]; then
    echo "Choose a new APKC_BUILD_DIR: $W" >&2; exit 4
  fi
  rm -rf "$W"
fi
mkdir -p "$W"/{player,maker}/{res,src,assets,lib,jar}
touch "$W/.maker-apkc-output"
APKC="${APKC_BIN:-apkc}"
export APKC_JOBS="${APKC_JOBS:-2}"
BASE="${MGBA_ANDROID_SRC:?}"
SDK="${ANDROID_HOME:?}"
BT="$SDK/build-tools/35.0.0"
KEY="${MAKER_KEYSTORE:?}"
source_shell(){
  local input="$1" out="$2"
  sed '/<manifest /a\    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="34"/>' "$input" > "$out"
}
source_shell player/src/main/AndroidManifest.xml "$W/player/AndroidManifest.xml"
source_shell maker/src/main/AndroidManifest.xml "$W/maker/AndroidManifest.xml"
for part in player maker; do
  mkdir -p "$W/$part/res/values"
  printf '%s\n' '<resources><string name="build_about">GBA2APK Maker</string></resources>' > "$W/$part/res/values/strings.xml"
done
sed -i 's/targetSdkVersion="34"/targetSdkVersion="35"/g' "$W/maker/AndroidManifest.xml"
cp -a player/src/main/res/. "$W/player/res/"
cp -a player/src/main/java/. "$W/player/src/"
cp -a shared/src/main/java/. "$W/player/src/"
cp -a "${PLAYER_LIBRARIES:?}/." "$W/player/lib/"
cp -a maker/src/main/res/. "$W/maker/res/"
cp -a maker/src/main/java/. "$W/maker/src/"
cp -a shared/src/main/java/. "$W/maker/src/"
cp -a maker/src/main/assets/. "$W/maker/assets/"
cp "$BASE/LICENSE" "$W/player/assets/mGBA-LICENSE.txt"
cp NOTICE.txt "$W/player/assets/SOURCE-NOTICE.txt"
cp NOTICE.txt "$W/maker/assets/SOURCE-NOTICE.txt"
cp licenses/APACHE-2.0.txt "$W/maker/assets/APKSIG-LICENSE.txt"
cp "${APKSIG_LIBRARY:?Build manual once to extract apksig from the pinned SDK}" "$W/maker/jar/apksig.jar"
for part in player maker; do
  (
    cd "$W/$part"
    "$APKC" build --signer jvm --keystore "$KEY" --storepass "${MAKER_KEY_PASS:?}" --keyalias "${MAKER_KEY_ALIAS:-maker}"
  )
  "$BT/zipalign" -c -P 16 4 "$W/$part/build/app.apk"
  java -jar "$BT/lib/apksigner.jar" verify --verbose "$W/$part/build/app.apk"
  if [ "$part" = player ]; then cp "$W/player/build/app.apk" "$W/maker/assets/player.apk"; fi
done
cp "$W/maker/build/app.apk" "$W/GBA2APK-Maker.apk"
python3 scripts/verify-classic-production.py --apk "$BT/aapt2" "$W/GBA2APK-Maker.apk" "$W/player/build/app.apk"
echo "$W/GBA2APK-Maker.apk"
