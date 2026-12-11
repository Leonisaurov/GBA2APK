#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${ANDROID_SDK35_DIR:?Set the official Android 35 platform directory (contains android.jar and source.properties)}"
grep -Eq '^AndroidVersion.ApiLevel[[:space:]]*=[[:space:]]*35$' "$ANDROID_SDK35_DIR/source.properties"
umask 077
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/src" "$tmp/classes"
touch "$tmp/.ephemeral-player-seam"
cp -a ../../../player/src/main/java/. "$tmp/src/"
cp -a ../../../shared/src/main/java/. "$tmp/src/"
package="$tmp/src/com/gitsnup/mgbaandroid"
cp SafeRecoveryWindow.java PlayerRecoveryIngress.java "$package/"
mode=()
if [[ ${MAKER_RECOVERY_LIFECYCLE_QA:-0} == 1 ]]; then
  cp RecoveryLifecycleProbe.java "$package/"
  mode=(--lifecycle-probe)
fi
python3 -B overlay-activity-recovery-lab.py "$package/DirectActivity.java" "$tmp" "${mode[@]}"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
mapfile -d '' -t all < <(find "$tmp/src" -name '*.java' -print0)
if command -v "${j}javac" >/dev/null; then
  "${j}javac" -source 8 -target 8 -cp "$ANDROID_SDK35_DIR/android.jar" -d "$tmp/classes" "${all[@]}"
else
  "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$ANDROID_SDK35_DIR/android.jar" -d "$tmp/classes" "${all[@]}"
fi
test -s "$tmp/classes/com/gitsnup/mgbaandroid/DirectActivity.class"
echo 'PASS disposable DirectActivity, Link owner gate and lifecycle seams compile against Android SDK 35; no packaged app'
if [[ ${MAKER_RECOVERY_LIFECYCLE_QA:-0} == 1 ]]; then
  test -s "$tmp/classes/com/gitsnup/mgbaandroid/RecoveryLifecycleProbe.class"
  echo 'PASS API 35 disposable Player lifecycle instrumentation source compile'
fi
# Optional package mode: explicit fixture tooling plus an unused output path.
if [[ $# != 0 ]]; then
  [[ $# == 1 && $1 == /* && ! -e $1 && ${MAKER_RECOVERY_LIFECYCLE_QA:-0} == 1 ]] || exit 64
  : "${ANDROID_SDK35_BUILD_TOOLS:?Set the Android 35 build-tools directory}"
  : "${MAKER_PLAYER_FIXTURE_LIBS:?Set the native Player fixture lib directory with x86_64/libmain.so}"
  : "${GBA_LLVM:?Set ARM fixture toolchain bin path}"
  output="$1"
  bt="$ANDROID_SDK35_BUILD_TOOLS"
  test -s "$MAKER_PLAYER_FIXTURE_LIBS/x86_64/libmain.so"
  mkdir "$tmp/dex" "$tmp/assets"
  bash ../build-android-a-fixtures.sh "$tmp/assets"
  cp "$tmp/assets/link-a-role1.gba" "$tmp/game.gba"
  python3 - ../../../player/src/main/AndroidManifest.xml "$tmp/manifest.xml" "$tmp/classes" "$tmp/classes.jar" <<'PY'
import pathlib,sys,zipfile
manifest=pathlib.Path(sys.argv[1]).read_text()
old='package="app.gbamaker.game.g0000000000000000"'
assert manifest.count(old)==1 and '<instrumentation' not in manifest and '<uses-sdk' not in manifest
package='app.gbamaker.recoverylifecyclelab'
manifest=manifest.replace(old,'package="'+package+'"')
manifest=manifest.replace('<application ', '<uses-sdk android:minSdkVersion="26" android:targetSdkVersion="35"/>\n    <application android:debuggable="true" ',1)
probe='com.gitsnup.mgbaandroid.RecoveryLifecycleProbe'
manifest=manifest.replace('</manifest>',f'    <instrumentation android:name="{probe}" android:targetPackage="{package}"/>\n</manifest>')
pathlib.Path(sys.argv[2]).write_text(manifest)
classes=pathlib.Path(sys.argv[3])
with zipfile.ZipFile(sys.argv[4],"w",zipfile.ZIP_DEFLATED) as out:
    for item in sorted(classes.rglob("*.class")):
        out.write(item,item.relative_to(classes).as_posix())
PY
  "$bt/d8" --min-api 26 --lib "$ANDROID_SDK35_DIR/android.jar" --output "$tmp/dex" "$tmp/classes.jar"
  "$bt/aapt2" compile --dir ../../../player/src/main/res -o "$tmp/res.zip"
  "$bt/aapt2" link -I "$ANDROID_SDK35_DIR/android.jar" --manifest "$tmp/manifest.xml" -o "$tmp/unsigned.apk" "$tmp/res.zip"
  python3 - "$tmp/unsigned.apk" "$tmp/dex/classes.dex" "$tmp/game.gba" "$MAKER_PLAYER_FIXTURE_LIBS/x86_64" <<'PY'
import pathlib,sys,zipfile
libs=pathlib.Path(sys.argv[4])
with zipfile.ZipFile(sys.argv[1],"a",zipfile.ZIP_DEFLATED) as out:
    out.write(sys.argv[2],"classes.dex")
    out.write(sys.argv[3],"assets/game.gba")
    for lib in sorted(libs.glob("lib*.so")):
        assert lib.is_file()
        out.write(lib,"lib/x86_64/"+lib.name)
PY
  "$bt/zipalign" -f 4 "$tmp/unsigned.apk" "$tmp/aligned.apk"
  python3 -c 'import secrets; print(secrets.token_hex(32))' > "$tmp/key.pass"
  "${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias lab -dname CN=EphemeralLinkLifecycle     -validity 1 -storetype PKCS12 -keystore "$tmp/key.p12" -storepass:file "$tmp/key.pass" >/dev/null 2>&1
  "$bt/apksigner" sign --ks "$tmp/key.p12" --ks-pass "file:$tmp/key.pass" --out "$tmp/lab.apk" "$tmp/aligned.apk"
  "$bt/apksigner" verify "$tmp/lab.apk"
  "$bt/aapt2" dump badging "$tmp/lab.apk" > "$tmp/badging"
  grep -q "^package: name='app.gbamaker.recoverylifecyclelab'" "$tmp/badging"
  cp "$tmp/lab.apk" "$output"
  echo 'PASS isolated lifecycle instrumentation APK prepared for AOSP API 35, not a release'
fi
