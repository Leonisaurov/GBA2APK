#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd "$(dirname "$0")" && pwd);root=$(cd "$here/../.." && pwd)
: "${JAVA_HOME:?need JDK 21}" "${ANDROID_HOME:?need matched Android SDK}"
[[ $# == 1 ]] || { echo 'usage: build-and-parity.sh EMPTY_WORK_DIRECTORY' >&2;exit 2; }
work=$(realpath -m -- "$1")
mkdir -p "$work"
[[ -z "$(find "$work" -mindepth 1 -maxdepth 1 -print -quit)" ]] || {
    echo 'Choose an empty temporary directory (never reuse a signing key)' >&2;exit 2;
}
export BUILD_TOOLS_DIR="${BUILD_TOOLS_DIR:-$ANDROID_HOME/build-tools/35.0.0}"
export ANDROID_JAR="${ANDROID_JAR:-$ANDROID_HOME/platforms/android-35/android.jar}"
export GBA2APK_FACTORY_DEPS="${GBA2APK_FACTORY_DEPS:-$work/dependencies}"
export GBA2APK_DEBUG_KEYSTORE="$work/ephemeral.keystore"
export APKC_JOBS=1
export PATH="$JAVA_HOME/bin:$PATH"
: "${GBA2APK_APKC_BIN:?need exact pinned apkc, no fallback}"
pin=e7bfd01bdd76f829fe6a714dabb0749298efb629
go_bin="${GO_BIN:-go}"
test -x "$GBA2APK_APKC_BIN" && test -x "$BUILD_TOOLS_DIR/dexdump"
stamp=$("$go_bin" version -m "$GBA2APK_APKC_BIN")
grep -F "vcs.revision=$pin" <<<"$stamp"
grep -F 'vcs.modified=false' <<<"$stamp"
for backend in apkc sdk;do
    bash "$root/factory/build.sh" --backend "$backend" "$work/factory-$backend.apk"
    GBA2APK_FACTORY_DETACHED=1 bash "$root/factory/test.sh" "$work/factory-$backend.apk" "$work/child-$backend.apk"
done
bash "$root/factory/check-backend-parity.sh" "$BUILD_TOOLS_DIR" "$work/factory-apkc.apk" "$work/factory-sdk.apk" \
    "$work/child-apkc.apk" "$work/child-sdk.apk"
# Existing emulator smoke consumes these names. Before running it, also
# install/launch the Factory on ART via launch-factory-art.sh.
ln "$work/factory-apkc.apk" "$work/factory.apk"
ln "$work/child-apkc.apk" "$work/child.apk"
node "$root/java/tests/fixture.js" "$work/transient.gba"
sha256sum "$work/transient.gba" | cut -c1-16 >"$work/fixture-id"
rm -- "$work/transient.gba"
