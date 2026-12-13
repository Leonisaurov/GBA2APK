#!/usr/bin/env bash
# Reproduce representative ROM-less CPU, PPU and BIOS regressions with stock mGBA.
set -euo pipefail
extended=
if [[ $# == 4 && $1 == --extended ]]; then
    extended=$(realpath -- "$4")
    shift
    test -f "$extended"
    set -- "$1" "$2"
fi
if [[ $# != 2 ]]; then
    printf 'Usage: %s [--extended] mGBA-0.10.5-source static-build-directory [matching-stock-libretro.so]\n' "$0" >&2
    exit 2
fi
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
mgba_src=$(realpath -- "$1")
mgba_build=$(realpath -- "$2")
pin=26b7884bc25a5933960f3cdcd98bac1ae14d42e2
if [[ $(git -C "$mgba_src" rev-parse HEAD) != "$pin" ]] ||
    ! git -C "$mgba_src" diff --quiet HEAD --; then
    printf 'The smoke matrix requires clean stock mGBA %s.\n' "$pin" >&2
    exit 2
fi
test -f "$mgba_build/libmgba.a"
test -f "$mgba_build/include/mgba/flags.h"
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export TMPDIR="$tmp"
oracle(){
    local source="$1" test
    shift
    "${CC:-cc}" -std=gnu11 -O2 -Wall -Wextra -Werror -DENABLE_VFS -DENABLE_DIRECTORIES \
        -I"$mgba_src/include" -I"$mgba_build/include" -c "$here/$source" -o "$tmp/oracle.o"
    "${CC:-cc}" "$tmp/oracle.o" "$mgba_build/libmgba.a" -pthread -lm -o "$tmp/oracle"
    for test in "$@"; do node "$here/$test" "$tmp/oracle"; done
}
cpu=(detached-copied-thumb-high-literal-add-pc.js)
if [[ -n $extended ]]; then
    cpu+=(detached-copied-arm-tag-literal-bx.js detached-copied-thumb-pic-literal-bx.js)
fi
oracle copied-thumb-shifted-add-pc-mgba.c "${cpu[@]}"
oracle bios-timer-reset-mgba.c detached-bios-ram-mask-reset.js
oracle bldalpha-cpu-phase-mgba.c detached-bldalpha-cpu-phase.js
echo 'PASS detached stock mGBA smoke: Thumb dispatch, BIOS RAM masks and scanline alpha'

if [[ -n $extended ]]; then
    oracle affine-obj-clip-cpu-phase-mgba.c detached-affine-obj-clip-cpu-phase.js
    oracle affine-slopes-cpu-phase-mgba.c detached-affine-slopes-cpu-phase.js
    node "$here/detached-normal-sio.js" "$extended"
    node "$here/detached-unused-psg-lanes.js" "$extended"
    MGBA_CORE="$extended" node "$here/../../experiments/timer0-store-prefix-oracle/byte-beats.js"
    echo 'PASS extended detached stock mGBA matrix: ARM/Thumb interworking, affine PPU, disconnected SIO, PSG and scoped WRAM timing'
fi
