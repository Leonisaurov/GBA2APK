#!/usr/bin/env bash
# Build only disposable Link lab materials from the exact tracked checkout.
set -euo pipefail
cd "$(dirname "$0")"
[[ ${MAKER_LINK_KVM_QA:-} == 1 ]] || { echo 'Set MAKER_LINK_KVM_QA=1 for disposable fixture preparation.' >&2; exit 64; }
[[ "$#" == 1 && "$1" == /* && ! -e "$1" ]] || { echo 'Supply a new private absolute output directory.' >&2; exit 64; }
: "${ANDROID_SDK_ROOT:?}"
: "${JAVA_HOME:?A supported desktop JDK is needed}"
export ANDROID_HOME="$ANDROID_SDK_ROOT"
export PATH="$JAVA_HOME/bin:$PATH"
export JAVA_BIN="$JAVA_HOME/bin/java" JAVA="$JAVA_HOME/bin/java" JAVAC="$JAVA_HOME/bin/javac" KEYTOOL="$JAVA_HOME/bin/keytool"
export GBA_LLVM="$ANDROID_SDK_ROOT/ndk/28.1.13356709/toolchains/llvm/prebuilt/linux-x86_64/bin"
export JNI_HEADERS="$JAVA_HOME/include"
: "${NATIVE_JOBS:=2}"
export NATIVE_JOBS
out="$1"
top="$(git -C ../.. rev-parse --show-toplevel)"
umask 077
mkdir -m 0700 "$out"
scratch="$(mktemp -d "${RUNNER_TEMP:-/tmp}/maker-link-build.XXXXXXXX")"
trap 'rm -rf -- "$scratch"' EXIT
git -C "$top" archive HEAD maker-emulator/player maker-emulator/maker maker-emulator/scripts \
    maker-emulator/experiments/link-serial-only maker-emulator/NOTICE.txt maker-emulator/licenses | tar -x -C "$scratch"
q="$scratch/maker-emulator"
if find "$q" -type f | grep -Ei '\.(gba|agb|gbc?|apk|sav|p12|jks|keystore|key|pem)$'; then
    echo 'Refused pre-existing binary cartridge, APK, save, or key in lab source.' >&2; exit 1
fi
python3 - "$q" <<'PY'
import pathlib,re,sys
root=pathlib.Path(sys.argv[1])/"player"/"src"/"main"
a=root/"java/com/gitsnup/mgbaandroid/DirectActivity.java"
s=a.read_text()
gate=r"(?m)^( +private static final boolean LAN_LINK_MENU=)(?:true|false);$"
s,n=re.subn(gate,r"\g<1>true;",s)
if n!=1: raise SystemExit("Expected exactly one canonical Link menu gate")
a.write_text(s)
manifest=root/"AndroidManifest.xml"
s=manifest.read_text()
s,n=re.subn(r'(android:versionName=")([0-9.]+)(")',r'\g<1>\g<2>-lab\3',s,count=1)
if n!=1 or '<uses-sdk' in s: raise SystemExit("Expected the production Player manifest")
lines=['    <uses-sdk android:minSdkVersion="26" android:targetSdkVersion="34"/>']
for p in ("INTERNET","ACCESS_NETWORK_STATE"):
    if f'android.permission.{p}"' not in s:
        raise SystemExit("Expected the real opt-in Player manifest's LAN permissions")
line=s.index("\n")
manifest.write_text(s[:line]+"\n"+"\n".join(lines)+s[line:])
PY
echo 'PASS build isolation: prepared Link gate and LAN permissions in disposable tracked source copy'
kit="$scratch/template"
mkdir -p "$kit"/{src,res,lib}
cp -- "$q/player/src/main/AndroidManifest.xml" "$kit/"
cp -a "$q/player/src/main/java/." "$kit/src/"
# Only Android compilation sees Android logging; the JVM peer uses pristine shared TLS.
cp "$q/experiments/link-serial-only/LinkLabTlsTrace.java" "$kit/src/com/gitsnup/mgbaandroid/"
# Player presence integration reuses the same observation-only markers
# as the plain Activity probe. Instrument only the disposable overlay.
if [[ ${MAKER_LINK_DUAL_PLAYER_AOSP:-0} == 1 ]]; then
    package_dir="$kit/src/com/gitsnup/mgbaandroid"
    cp "$q/experiments/link-serial-only/LinkPresenceLabTrace.java" "$package_dir/"
    python3 -B "$q/experiments/link-serial-only/instrument-sdk-minimal-presence.py" \
        "$package_dir/DirectLanPresencePanel.java" "$package_dir/DirectLanRequest.java" --player
fi
# Lab and candidate use the same host-key implementation; no key-profile override.
python3 -B "$q/experiments/link-serial-only/instrument-sdk-link-lab.py" "$kit/src/com/gitsnup/mgbaandroid"
cp -a "$q/player/src/main/res/." "$kit/res/"
if [[ ${MAKER_LINK_LAB_COMPILE_ONLY:-} == 1 ]]; then
    sdk_jar="$ANDROID_SDK_ROOT/platforms/android-35/android.jar"
    d8="$ANDROID_SDK_ROOT/build-tools/35.0.0/d8"
    [[ -s "$sdk_jar" && -x "$d8" ]] || {
        echo 'Install Android SDK 35 and Build Tools 35.0.0 for the lab compile check.' >&2; exit 78; }
    mkdir "$scratch/classes" "$scratch/dex"
    mapfile -d '' -t sources < <(find "$kit/src" -type f -name '*.java' -print0)
    "$JAVAC" -source 8 -target 8 -Xlint:-options -cp "$sdk_jar" -d "$scratch/classes" "${sources[@]}"
    # D8 consumes the same classes that the lab APK would package. Keep
    # intermediate files private and publish only this compile status.
    python3 - "$scratch/classes" "$scratch/classes.jar" <<'PYZIP'
import pathlib,sys,zipfile
root=pathlib.Path(sys.argv[1])
with zipfile.ZipFile(sys.argv[2],"w",zipfile.ZIP_DEFLATED) as output:
    for cls in sorted(root.rglob("*.class")):
        output.write(cls,cls.relative_to(root).as_posix())
PYZIP
    "$d8" --min-api 26 --lib "$sdk_jar" --output "$scratch/dex" "$scratch/classes.jar"
    test -s "$scratch/dex/classes.dex"
    bash "$q/experiments/link-serial-only/build-sdk-link-ui-helper.sh" "$scratch/ui-helper-check"
    echo 'PASS instrumented Link lab Java and D8 (SDK 35); no KVM or retained APK or keys'
    exit 0
fi
export NATIVE_OUT="$scratch/native" MGBA_BUILD_BASE="$scratch/native" PLAYER_LIBRARIES="$scratch/player-libs"
bash "$q/scripts/build-native.sh" x86_64 >"$scratch/native.log" 2>&1 || { tail -30 "$scratch/native.log"; exit 1; }
bash "$q/scripts/build-direct-native.sh" x86_64
bash "$q/scripts/prepare-release-tools.sh" "$scratch/tools" >"$scratch/tools.log" 2>&1 || { tail -18 "$scratch/tools.log"; exit 1; }
cp -a "$PLAYER_LIBRARIES/." "$kit/lib/"
key="$scratch/disposable-signing.p12"
"$KEYTOOL" -genkeypair -keyalg RSA -keysize 2048 -alias lab -dname CN=MakerLinkEphemeralTemplate \
    -validity 1 -storetype PKCS12 -keystore "$key" -storepass MakerLabEphemeralOnly >/dev/null 2>&1
(cd "$kit" && "$scratch/tools/apkc" build --signer jvm --keystore "$key" --storepass MakerLabEphemeralOnly --keyalias lab) \
    >"$scratch/template.log" 2>&1 || { tail -20 "$scratch/template.log"; exit 1; }
bash "$q/experiments/link-serial-only/build-sdk-player-fixture.sh" "$kit/build/app.apk" "$out/player"
if [[ ${MAKER_LINK_DUAL_QA:-} == 1 ]]; then
    bash "$q/experiments/link-serial-only/build-sdk-player-fixture.sh" "$kit/build/app.apk" "$out/player-host" 0
    bash "$q/experiments/link-serial-only/build-sdk-link-ui-helper.sh" "$out/ui-helper"
    mkdir "$out/peer"
    bash "$q/experiments/link-serial-only/build-android-a-fixtures.sh" "$out/peer"
    echo 'PASS prepared two distinct disposable Android role APKs; no desktop peer or APK uploads'
    exit 0
fi
export MGBA_SOURCE="$scratch/native/upstream" MGBA_PIC="$scratch/hostcore"
cmake="$ANDROID_SDK_ROOT/cmake/3.22.1/bin/cmake"
ninja="$ANDROID_SDK_ROOT/cmake/3.22.1/bin/ninja"
"$cmake" -S "$MGBA_SOURCE" -B "$MGBA_PIC" -G Ninja -DCMAKE_MAKE_PROGRAM="$ninja" \
    -DLIBMGBA_ONLY=ON -DBUILD_SHARED_LIBS=OFF -DCMAKE_POSITION_INDEPENDENT_CODE=ON -DCMAKE_BUILD_TYPE=Release \
    >"$scratch/peer-build.log" 2>&1 || { tail -30 "$scratch/peer-build.log"; exit 1; }
"$cmake" --build "$MGBA_PIC" --target mgba --parallel "$NATIVE_JOBS" >>"$scratch/peer-build.log" 2>&1 || {
    tail -30 "$scratch/peer-build.log"; exit 1; }
bash "$q/experiments/link-serial-only/android-a-counterpart.sh" prepare "$out/peer"
"$GBA_LLVM/x86_64-linux-android26-clang" -O2 -Wall -Wextra -Werror \
    "$q/experiments/link-serial-only/sdk-link-route.c" -o "$out/peer/sdk-link-route"
echo 'PASS locally prepared lab APK and desktop peer; no key or APK was uploaded'
