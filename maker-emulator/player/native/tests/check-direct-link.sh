#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
: "${MGBA_SOURCE:?Set source for the same pinned stock Maker mGBA build}"
: "${MGBA_HOST:?Set build folder with static library and generated headers}"
: "${GBA_LLVM:?Set ARM-capable clang/lld/llvm-objcopy directory (Android NDK LLVM bin)}"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
fixture=../../../experiments/link-serial-only
"${CC:-cc}" -std=c11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 \
    -Wall -Wextra -Werror -I"$MGBA_SOURCE/include" -I"$MGBA_HOST/include" \
    ../direct_link.c direct_link_test.c "$MGBA_HOST/libmgba.a" -lm -o "$work/test-link"
for name in solo role0 role1; do
    src=direct_link_solo_guest.c
    role=0
    if [[ "$name" != solo ]]; then src="$fixture/rearm-guest.c"; role="${name#role}"; fi
    "$GBA_LLVM/clang" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Os -Wall -Wextra -Werror \
        -ffreestanding -fno-builtin -nostdlib -fuse-ld=lld -Wl,-T,"$fixture/rearm.ld" \
        -DLOCAL_ROLE="$role" "$fixture/rearm-header.s" "$src" -o "$work/$name.elf"
    "$GBA_LLVM/llvm-objcopy" -O binary "$work/$name.elf" "$work/$name.gba"
done
if cmp -s "$work/role0.gba" "$work/role1.gba"; then
    echo 'Expected distinct Link guest binaries.' >&2; exit 1
fi
if ! timeout 45 "$work/test-link" "$work/solo.gba" "$work/role0.gba" "$work/role1.gba" >"$work/result" 2>&1; then
    tail -60 "$work/result" >&2; exit 1
fi
grep '^PASS ' "$work/result"
