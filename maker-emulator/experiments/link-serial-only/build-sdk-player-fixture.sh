#!/usr/bin/env bash
set -euo pipefail
: "${ANDROID_SDK_ROOT:?Set Android SDK root}"
: "${GBA_LLVM:?Set Android NDK clang, lld and objcopy directory}"
[[ $# == 2 || $# == 3 ]] || { echo "Usage: $0 /absolute/QA-player-template.apk /new/absolute/output-directory [role:0|1]" >&2; exit 2; }
template="$1" out="$2" role="${3:-1}"
[[ "$role" == 0 || "$role" == 1 ]] || exit 2
[[ "$template" == /* && -f "$template" && "$out" == /* && ! -e "$out" ]] || exit 2
cd "$(dirname "$0")"
bt="$ANDROID_SDK_ROOT/build-tools/35.0.0"
scratch="$(mktemp -d)"
trap 'rm -rf -- "$scratch"' EXIT
umask 077
"$bt/aapt2" dump badging "$template" >"$scratch/template"
grep -Eq "^package: name='app[.]gbamaker[.]game[.]g0000000000000000'.* versionName='[0-9.]+-lab'" "$scratch/template" ||
   { echo "Not an explicitly versioned lab player template" >&2; exit 1; }
"$bt/aapt2" dump permissions "$template" >"$scratch/permissions"
for name in INTERNET ACCESS_NETWORK_STATE; do
    grep -Fq "android.permission.$name" "$scratch/permissions"
done
if [[ "${MAKER_BT_SOLO_UPGRADE_FIXTURE:-0}" == 1 ]]; then
    [[ "$role" == 0 ]] || exit 64
    "$GBA_LLVM/clang" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Os -Wall -Wextra -Werror \
        -ffreestanding -fno-builtin -nostdlib -fuse-ld=lld -Wl,-T,rearm.ld \
        rearm-header.s solo-upgrade-fixture.c -o "$scratch/solo.elf"
    "$GBA_LLVM/llvm-objcopy" -O binary "$scratch/solo.elf" "$scratch/link-a-role0.gba"
else
    bash ./build-android-a-fixtures.sh "$scratch"
fi
fixture_key="$scratch/fixture.p12"
if [[ -n "${MAKER_LINK_STABLE_QA_KEY:-}" ]]; then
    [[ "$MAKER_LINK_STABLE_QA_KEY" == /* && -f "$MAKER_LINK_STABLE_QA_KEY" ]] || exit 64
    : "${MAKER_LINK_STABLE_QA_PASSWORD:?Use a dedicated QA signing key}"
    fixture_key="$MAKER_LINK_STABLE_QA_KEY"
else
    if [[ -v MAKER_LINK_STABLE_QA_PASSWORD ]]; then exit 64; fi
    "${KEYTOOL:-keytool}" -genkeypair -keyalg RSA -keysize 2048 -alias fixture -dname CN=MakerIsolatedSdkLink \
        -validity 1 -storetype PKCS12 -keystore "$fixture_key" -storepass LocalQATestOnly
fi
m=../../maker/src/main/java/app/gbamaker/maker
java="${JAVA_BIN:-java}"
"$java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -cp "$bt/lib/apksigner.jar" -d "$scratch" \
    "$m"/{TemplateApk,PackageId}.java LinkFixtureApk.java
id="$("$java" -cp "$scratch:$bt/lib/apksigner.jar" app.gbamaker.maker.LinkFixtureApk \
    "$template" "$scratch/link-a-role$role.gba" "$fixture_key" "$scratch/link-role$role-qa.apk")"
"$bt/zipalign" -c -P 16 4 "$scratch/link-role$role-qa.apk"
"$bt/aapt2" dump badging "$scratch/link-role$role-qa.apk" >"$scratch/fixture"
grep -qF "package: name='$id'" "$scratch/fixture"
mkdir "$out"
cp -- "$scratch/link-role$role-qa.apk" "$out/"
printf '%s\n' "$id/com.gitsnup.mgbaandroid.DirectActivity" >"$out/component.txt"
echo "PASS isolated x86_64 fixture pack/sign/align; no release key or external ROM"
