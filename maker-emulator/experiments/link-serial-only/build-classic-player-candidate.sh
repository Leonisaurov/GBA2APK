#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
[[ $# == 1 && "$1" == /* && ! -e "$1" ]] || exit 64
: "${ANDROID_SDK_ROOT:?}" "${GBA_LLVM:?}" "${PLAYER_LIBRARIES:?Two exact Maker ABI libraries}"
out="$1" sdk="$ANDROID_SDK_ROOT"
bt="$sdk/build-tools/35.0.0"
jar="$sdk/platforms/android-35/android.jar"
root=../..
temp="$(mktemp -d)"
trap 'rm -rf "$temp"' EXIT
mkdir -p "$out" "$temp"/{cls,dex,assets}
test -s "$PLAYER_LIBRARIES/x86_64/libmain.so"
sed -e 's/android:versionName="\([^"]*\)"/android:versionName="\1-lab"/' \
    -e '/<uses-permission android:name="android.permission.VIBRATE"/a\    <uses-permission android:name="android.permission.BLUETOOTH_CONNECT"/>' \
    -e '/<activity android:name/i\        <meta-data android:name="app.gbamaker.LAB_CLASSIC_LINK" android:value="true"/>' \
    "$root/player/src/main/AndroidManifest.xml" > "$temp/manifest.xml"
if [[ -n "${MAKER_BT_LAB_REVISION:-}" ]]; then
    [[ "$MAKER_BT_LAB_REVISION" =~ ^[1-9][0-9]{0,7}$ ]] || exit 64
    sed -i -e "s/android:versionCode=\"[0-9]*\"/android:versionCode=\"$MAKER_BT_LAB_REVISION\"/" "$temp/manifest.xml"
fi
if [[ "${MAKER_BT_GENERATED_CI:-0}" == 1 ]]; then
    [[ "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${MAKER_BT_CLASSIC_DISPOSABLE:-0}" == 1 ]] || exit 64
    sed -i -e 's/<application /<application android:debuggable="true" /' \
      -e '/<activity android:name/i\        <meta-data android:name="app.gbamaker.LAB_CLASSIC_FIXTURE" android:value="true"/>' "$temp/manifest.xml"
fi
mapfile -d '' src < <(find "$root/player/src/main/java" "$root/shared/src/main/java" -name '*.java' -print0)
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$jar" -d "$temp/cls" "${src[@]}"
mapfile -d '' code < <(find "$temp/cls" -name '*.class' -print0)
java -cp "$bt/lib/d8.jar" com.android.tools.r8.D8 --release --min-api 26 --lib "$jar" --output "$temp/dex" "${code[@]}"
"$bt/aapt2" compile --dir "$root/player/src/main/res" -o "$temp/res.zip"
"$bt/aapt2" link --manifest "$temp/manifest.xml" --min-sdk-version 26 --target-sdk-version 34 \
    -I "$jar" -R "$temp/res.zip" -o "$temp/player-template.apk"
python3 "$root/scripts/zip-append.py" "$temp/player-template.apk" "$temp/dex" "$PLAYER_LIBRARIES" "$temp/assets"
roles=(0 1)
if [[ "${MAKER_BT_SOLO_UPGRADE_FIXTURE:-0}" == 1 ]]; then
    [[ "${MAKER_BT_GENERATED_CI:-0}" == 0 ]] || exit 64
    roles=(0)
fi
for role in "${roles[@]}"; do
    bash build-sdk-player-fixture.sh "$temp/player-template.apk" "$out/role$role" "$role"
    "$bt/aapt2" dump permissions "$out/role$role/link-role$role-qa.apk" |
        grep -F 'android.permission.BLUETOOTH_CONNECT'
    "$bt/apksigner" verify "$out/role$role/link-role$role-qa.apk"
done
if [[ "${#roles[@]}" == 2 ]]; then
    ! cmp -s "$out/role0/component.txt" "$out/role1/component.txt"
fi
echo 'PASS signed Maker-materialized synthetic Player candidate APKs'
