#!/usr/bin/env bash
# Factory packaging/signing regression without an emulator or ART execution.
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
backend=apkc
preflight=0
if [[ ${1:-} == --preflight ]]; then preflight=1; shift; fi
if [[ ${1:-} == --backend && $# == 2 ]]; then backend=$2; shift 2; fi
if [[ $# != 0 || ( $backend != apkc && $backend != sdk ) ]]; then
    echo "usage: $0 [--preflight] [--backend apkc|sdk]" >&2
    exit 2
fi
missing=0
need() {
    if ! "$@"; then printf 'Missing prerequisite: %s\n' "$*" >&2; missing=1; fi
}
: "${JAVA_HOME:=/missing-java-home}"
: "${ANDROID_HOME:=${ANDROID_SDK_ROOT:-/missing-android-home}}"
sdk="$ANDROID_HOME/build-tools/35.0.0"
platform="$ANDROID_HOME/platforms/android-35/android.jar"
for name in java javac keytool; do need test -x "$JAVA_HOME/bin/$name"; done
for name in aapt2 d8 zipalign apksigner; do need test -x "$sdk/$name"; done
need test -r "$sdk/lib/apksigner.jar"
need test -r "$platform"
for name in factory/build.sh factory/test.sh factory/ci/check-detached-payload.py; do
    need test -r "$root/$name"
done
for name in node python3 unzip zip curl sha256sum; do need command -v "$name" >/dev/null; done
if [[ $backend == apkc ]]; then
    need test -r "$root/factory/ci/build-pinned-apkc.sh"
    version=$("${GO_BIN:-go}" version 2>/dev/null || :)
    if [[ $version != 'go version go1.26.11 '* ]]; then
        echo 'Missing prerequisite: Go 1.26.11 (set GO_BIN to the pinned executable)' >&2
        missing=1
    fi
fi
if (( missing )); then exit 2; fi
if (( preflight )); then
    echo 'Factory host tool paths found (dependencies and signatures not yet checked).'
    exit
fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
export JAVA_HOME ANDROID_HOME
export ANDROID_JAR="$platform" BUILD_TOOLS_DIR="$sdk"
export GBA2APK_FACTORY_DEPS="$work/deps" GBA2APK_DEBUG_KEYSTORE="$work/debug.keystore"
unset GBA2APK_FACTORY_TEST_BUNDLE GBA2APK_FACTORY_PROFILE_FILE GBA2APK_FACTORY_EMIT_ONLY GBA2APK_FACTORY_SYNTHETIC_MANIFEST
if [[ $backend == apkc ]]; then
    export GBA2APK_APKC_BIN="$work/apkc"
    bash "$root/factory/ci/build-pinned-apkc.sh" "$GBA2APK_APKC_BIN"
fi
bash "$root/factory/build.sh" --backend "$backend" "$work/factory.apk"
# Exercise the newly staged IRQ module under Rhino with these same pinned
# jars before verifying the separately compiled and signed synthetic APK.
node "$root/factory/tests/check-rhino-rom-irq.js"
# No ROM argument: test the repository-authored embedded synthetic demo.
GBA2APK_FACTORY_DETACHED=1 bash "$root/factory/test.sh" "$work/factory.apk" "$work/child.apk"
"$sdk/apksigner" verify --min-sdk-version 26 --verbose "$work/child.apk" >"$work/verify.txt"
grep -Fxq 'Verified using v2 scheme (APK Signature Scheme v2): true' "$work/verify.txt"
grep -Fxq 'Verified using v1 scheme (JAR signing): false' "$work/verify.txt"
echo 'PASS: synthetic child checked for raw ROM and verified with APK Signature Scheme v2 (not executed under ART).'
