#!/usr/bin/env bash
# Host smoke; no Android or ROM download. Requires CMake/Ninja, GCC, NDK Clang.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
upstream="$(cd "${MGBA_ANDROID_SRC:?Set MGBA_ANDROID_SRC to pinned mGBA source}" && pwd)"
sdk="${ANDROID_SDK_ROOT:?Set ANDROID_SDK_ROOT}"
toolset="$sdk/cmake/3.22.1/bin"
llvm="$sdk/ndk/28.1.13356709/toolchains/llvm/prebuilt/linux-x86_64/bin"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
cd "$out"
if ! "$toolset/cmake" -S "$upstream" -B core -G Ninja \
     -DCMAKE_MAKE_PROGRAM="$toolset/ninja" -DLIBMGBA_ONLY=ON \
     -DBUILD_SHARED_LIBS=OFF -DCMAKE_BUILD_TYPE=Release >configure.log 2>&1 ||
   ! "$toolset/cmake" --build core --target mgba --parallel "${NATIVE_JOBS:-3}" >build.log 2>&1; then
    tail -60 configure.log
    test ! -f build.log || tail -80 build.log
    exit 1
fi
"$llvm/clang" -target arm-none-eabi -march=armv4t -c "$here/persistence-fixture.S" -o cart.o
"$llvm/llvm-objcopy" -O binary -j .text cart.o cart.gba
python3 - <<'PY'
from pathlib import Path
p = Path("cart.gba")
a = bytearray(p.read_bytes())
a[0xbd] = (-sum(a[0xa0:0xbd]) - 0x19) & 255
p.write_bytes(a)
PY
"${CC:-cc}" -std=c11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA \
    -I"$upstream/include" -Icore/include "$here/persistence-smoke.c" core/libmgba.a -pthread -lm -o check
./check fresh "$PWD/cart.gba"
python3 - <<'PY'
from pathlib import Path
s = Path("cart.sav").read_bytes()
assert len(s) == 32768 and s[0] == 0x13 and s[1:] == bytes([255]) * (32768 - 1)
PY
./check reopen "$PWD/cart.gba"
printf '\377' | dd of=cart.sav bs=1 conv=notrunc status=none
if ./check reopen "$PWD/cart.gba" >negative.log 2>&1; then
    echo "FAIL altered battery marker should restore fresh-frame color" >&2
    exit 1
fi
grep -q 'reopened: guest sees save, red frame .* actual .* expected' negative.log
echo 'PASS altered save on disk changes rendered outcome (negative control)'
