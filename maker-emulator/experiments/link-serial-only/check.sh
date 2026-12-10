#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
U="${MGBA_SOURCE:?Set source for the same pinned stock Maker mGBA build}"
B="${MGBA_HOST:?Set host directory with static libmgba.a and generated includes}"
work="$(mktemp -d)"
trap 'rm -rf -- "$work"' EXIT
"${CC:-cc}" -std=c11 -D_GNU_SOURCE -DENABLE_VFS -DENABLE_DIRECTORIES -DM_CORE_GBA -O2 -Wall -Wextra -Werror \
    -I"$U/include" -I"$B/include" serial-only.c "$B/libmgba.a" -lm -o "$work/serial-only"
timeout 20 "$work/serial-only"
if [ "$#" -gt 0 ]; then
    f="$1/tools/gba-link-test-rom/fixtures/gba-link-continuous.gba"
    echo "c1fe01752d4f5863d6e3e1a9866b061aaadf2927ccc3df31ba9ecbf4bc68fe9d  $f" | sha256sum --check
    timeout 25 "$work/serial-only" "$f"
fi
if [[ -n ${GBA_LLVM:-} ]]; then
    for role in 0 1; do
        "$GBA_LLVM/clang" --target=arm-none-eabi -mcpu=arm7tdmi -marm -Os -Wall -Wextra -Werror \
            -ffreestanding -fno-builtin -nostdlib -fuse-ld=lld -Wl,-T,rearm.ld \
            -DLOCAL_ROLE="$role" rearm-header.s rearm-guest.c -o "$work/guest-$role.elf"
        "$GBA_LLVM/llvm-objcopy" -O binary "$work/guest-$role.elf" "$work/guest-$role.gba"
    done
    if cmp -s "$work/guest-0.gba" "$work/guest-1.gba"; then
        echo "Expected two different guest binaries" >&2; exit 1
    fi
    timeout 40 "$work/serial-only" "$work/guest-0.gba" "$work/guest-1.gba"
fi
