#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
BASE="${MGBA_BUILD_BASE:?Pinned compiled mGBA Android build base}"
SDK="${ANDROID_SDK_ROOT:?Set Android SDK root}"
OUT="${PLAYER_LIBRARIES:?Set explicit Player library output path}"
B="$SDK/ndk/28.1.13356709/toolchains/llvm/prebuilt/linux-x86_64/bin"
if [ "$#" = 0 ]; then set -- arm64-v8a x86_64; fi
for abi in "$@"; do
  case "$abi" in
    arm64-v8a) target=aarch64-linux-android ;;
    x86_64) target=x86_64-linux-android ;;
    *) echo Unsupported ABI "$abi" >&2; exit 1;;
  esac
  core="$BASE/obj-$abi/mgba"
  if [ ! -f "$core/libmgba.a" ]; then core="$BASE/object-$abi/mgba"; fi
  mkdir -p "$OUT/$abi"
  "$B/${target}26-clang" -shared -fPIC -O2 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -DMAKER_LINK -DMAKER_COOP \
    -I"$BASE/upstream/include" -I"$core/include" player/native/direct.c player/native/direct_link.c player/native/direct_link_jni.c player/native/direct_jni.c player/native/direct_audio_jni.c player/native/direct_solar_jni.c player/native/direct_rumble_jni.c player/native/direct_battery_jni.c \
    "$core/libmgba.a" -llog -lz -ldl -lm -Wl,-z,max-page-size=16384 -o "$OUT/$abi/libmain.so"
  "$B/llvm-readelf" -lW "$OUT/$abi/libmain.so" | awk '$1=="LOAD" {seen++; if($NF!="0x4000") bad++} END{exit(!seen || bad)}'
done
