#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT="$PWD"
TOOLCHAIN="${ANDROID_SDK_ROOT:?Set Android SDK path}"
OUT="${NATIVE_OUT:-$ROOT/build/native}"
mkdir -p "$OUT"
cd "$OUT"
OUT="$PWD"
MGBA_SHA=5013c5a96bc724178a7dcc2beac549a86068a828
if [ ! -d upstream ]; then
  curl -fsSL --retry 3 "https://codeload.github.com/Gitsnup/mgba-android/tar.gz/$MGBA_SHA" -o mgba.tar.gz
  printf '%s\n' '0111db2635d2c7c0756181a089f0b0ebc37bc69350bbf689a7ffd8dd0a73261b  mgba.tar.gz' | sha256sum -c -
  tmp="$(mktemp -d "$OUT/upstream.XXXXXX")"
  tar xzf mgba.tar.gz --strip-components=1 -C "$tmp"
  patch -d "$tmp" -p1 < "$ROOT/player/patches/player-native.patch"
  mv "$tmp" upstream
fi
if [ ! -d SDL2-2.30.9 ]; then
  curl -fsSL --retry 3 https://github.com/libsdl-org/SDL/releases/download/release-2.30.9/SDL2-2.30.9.tar.gz -o sdl.tar.gz
  printf '%s\n' '24b574f71c87a763f50704bbb630cbe38298d544a1f890f099a4696b1d6beba4  sdl.tar.gz' | sha256sum -c -
  tar xzf sdl.tar.gz
fi
C="$TOOLCHAIN/cmake/3.22.1/bin"
N="$TOOLCHAIN/ndk/28.1.13356709"
if [ "$#" = 0 ]; then set -- arm64-v8a; fi
test_cflags=
if [ "${MAKER_TEST_SILENT:-0}" = 1 ]; then
  test_cflags="-DGBA_MAKER_TEST_SILENT=1"
fi
for abi in "$@"; do
  case "$abi" in arm64-v8a|x86_64) ;; *) echo "Unknown ABI $abi" >&2; exit 3;; esac
  "$C/cmake" -G Ninja -S upstream/src/platform/android/app/src/main/cpp -B "object-$abi" \
    -DCMAKE_MAKE_PROGRAM="$C/ninja" -DCMAKE_TOOLCHAIN_FILE="$N/build/cmake/android.toolchain.cmake" \
    -DANDROID_ABI="$abi" -DANDROID_PLATFORM=android-26 -DANDROID_STL=c++_static \
    -DSDL2_SRC="$OUT/SDL2-2.30.9" -DCMAKE_BUILD_TYPE=Release -DCMAKE_C_FLAGS="$test_cflags"
  "$C/cmake" --build "object-$abi" --target main --parallel "${NATIVE_JOBS:-3}"
  mkdir -p "$OUT/libs/$abi"
  cp "object-$abi/libmain.so" "$OUT/libs/$abi/"
  "$N/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf" -lW "$OUT/libs/$abi/libmain.so" |
    awk '$1 == "LOAD" { n++; if($NF != "0x4000" && $NF != "0x10000") bad++ } END { exit (!n || bad) }'
done
