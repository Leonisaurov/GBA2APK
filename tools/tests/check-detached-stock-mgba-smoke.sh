#!/usr/bin/env bash
# Reproduce representative ROM-less CPU, PPU and BIOS regressions with stock mGBA.
set -euo pipefail
mode=default
core=
usage(){
    printf 'Usage: %s [--extended|--cpu|--ppu|--io|--recent|--core-contracts] mGBA-0.10.5-source static-build-directory [matching-stock-libretro.so]\n' "$0" >&2
    exit 2
}
case ${1-} in
    --extended|--cpu|--ppu|--io|--recent|--core-contracts) mode=${1#--}; shift;;
    -*) usage;;
esac
case $mode in
    extended|io|recent|core-contracts) [[ $# == 3 ]] || usage;;
    cpu) [[ $# == 2 || $# == 3 ]] || usage;;
    *) [[ $# == 2 ]] || usage;;
esac
if [[ $# == 3 ]]; then
    core=$(realpath -e -- "$3")
    test -f "$core"
    set -- "$1" "$2"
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
case $mode in
    default|extended|cpu)
        cpu=(detached-copied-thumb-high-literal-add-pc.js)
        if [[ $mode != default ]]; then
            cpu+=(detached-copied-arm-tag-literal-bx.js detached-copied-thumb-pic-literal-bx.js
                  detached-copied-thumb-adr-load-bx.js detached-copied-arm-literal-offset-add-pc.js
                  detached-copied-arm-adr-load-bx.js detached-copied-arm-register-shift-pc.js
                  detached-copied-arm-rrx-pc.js detached-copied-arm-register-right-shift-pc.js detached-copied-arm-adc-sbc-pc.js detached-copied-arm-adr-logical-pc.js detached-copied-thumb-adr-index-bx.js
                  detached-copied-arm-two-piece.js)
        fi
        oracle copied-thumb-shifted-add-pc-mgba.c "${cpu[@]}"
        oracle bios-timer-reset-mgba.c detached-bios-ram-mask-reset.js
        if [[ -n $core ]]; then
            bash "$here/../../experiments/arm7-user-bank-transfers/check.sh" "$core"
            bash "$here/../../experiments/arm7-status-return/check.sh" "$core"
            bash "$here/../../experiments/arm7-status-return-thumb/check.sh" "$core"
            node "$here/detached-arm-predicated-call-stock.js" "$core"
            node "$here/detached-thumb-high-register-stock.js" "$core"
            node "$here/detached-thumb-sp-relative-stock.js" "$core"
            node "$here/detached-arm-user-transfer-stock.js" "$core"
            node "$here/detached-thumb-bl-pair-stock.js" "$core"
            node "$here/detached-arm-multiple-user-bank-stock.js" "$core"
            node "$here/detached-arm-str-pc-stock.js" "$core"
            node "$here/detached-unaligned-load-stock.js" "$core"
            node "$here/detached-wram-store-mirror-stock.js" "$core"
            node "$here/detached-gnu-zero-data-fill.js" "$core"
            node "$here/detached-bios-dynamic-copy-source.js"
        fi
        echo 'PASS detached stock CPU/BIOS matrix';;
esac
case $mode in
    default|extended|ppu)
        oracle bldalpha-cpu-phase-mgba.c detached-bldalpha-cpu-phase.js
        if [[ $mode != default ]]; then
            oracle affine-obj-clip-cpu-phase-mgba.c detached-affine-obj-clip-cpu-phase.js
            oracle affine-slopes-cpu-phase-mgba.c detached-affine-slopes-cpu-phase.js
            oracle affine-pairs-cpu-phase-mgba.c detached-affine-pairs-cpu-phase.js
            oracle bitmap-obj-page-cpu-phase-mgba.c detached-bitmap-obj-page-cpu-phase.js
            oracle bitmap-clip-alpha-mgba.c detached-bitmap-clip-alpha.js
            oracle obj-plane-cpu-phase-mgba.c detached-obj-plane-cpu-phase.js
            oracle obj-mapping-cpu-phase-mgba.c detached-obj-mapping-cpu-phase.js
            GBA_OBJ_ODD_TILE=1 node "$here/detached-obj-mapping-cpu-phase.js" "$tmp/oracle"
            oracle obj-palette-bank-cpu-phase-mgba.c detached-obj-palette-bank-cpu-phase.js
            oracle obj-live-flip-cpu-phase-mgba.c detached-obj-live-flip-cpu-phase.js
            oracle bg-enable-cpu-phase-mgba.c detached-bg-enable-cpu-phase.js
            oracle oam-hblank-cpu-phase-mgba.c detached-oam-hblank-cpu-phase.js
            oracle vram-hblank-cpu-phase-mgba.c detached-vram-hblank-cpu-phase.js
            oracle dma-pram-pixels-mgba.c detached-dma-pram-pixels.js
            oracle obj-mosaic-width-mgba.c detached-obj-mosaic-width.js
            oracle display-mode-crossing-mgba.c detached-display-mode-crossing.js
            oracle text-affine-crossing-mgba.c detached-text-affine-crossing.js
            oracle text-character-aperture-mgba.c detached-text-character-aperture.js
            oracle affine-map-aperture-mgba.c detached-affine-map-aperture.js
        fi
        echo 'PASS detached stock PPU matrix';;
esac
case $mode in
    extended|io)
        node "$here/detached-normal-sio.js" "$core"
        node "$here/detached-rcnt-reserved-lanes.js" "$core"
        RCNT_SERIAL_PIN_WITNESS=1 node "$here/detached-rcnt-reserved-lanes.js" "$core"
        RCNT_MODE_PIN_WITNESS=1 node "$here/detached-rcnt-reserved-lanes.js" "$core"
        node "$here/detached-multiplayer-no-peer.js" "$core"
        node "$here/detached-bios-joybus-reset.js" "$core"
        node "$here/detached-boot-control-word.js" "$core"
        node "$here/detached-unused-psg-lanes.js" "$core"
        node "$here/detached-mixer-power-gains.js" "$core"
        node "$here/detached-psg-dac-trigger.js" "$core"
        node "$here/detached-fifo-master-gate.js" "$core"
        node "$here/detached-fifo-cart-source-step.js" "$core"
        node "$here/detached-dma-gamepak-source-step.js" "$core"
        node "$here/detached-dma-address-modes.js" "$core"
        node "$here/detached-gamepak-absent-lanes.js" "$core"
        oracle timer-hot-divider-mgba.c detached-timer-hot-divider.js
        MGBA_CORE="$core" node "$here/../../experiments/timer0-store-prefix-oracle/byte-beats.js"
        echo 'PASS detached stock MMIO and scoped timing matrix';;
esac
# Run the newer cold matrices as a separate bounded gate. Retain the established
# default/extended selections so callers can opt into this extra compile time.
if [[ $mode == recent ]]; then
    node "$here/detached-arm-logical-register-stock.js" "$core"
    node "$here/detached-arm-long-multiply-stock.js" "$core"
    node "$here/detached-arm-short-multiply-stock.js" "$core"
    node "$here/detached-arm-immediate-carry-stock.js" "$core"
    node "$here/detached-thumb-add-sub-stock.js" "$core"
    node "$here/detached-thumb-imm-shift-stock.js" "$core"
    node "$here/detached-thumb-boolean-stock.js" "$core"
    node "$here/detached-thumb-multiply-stock.js" "$core"
    oracle bitmap-mode-cpu-phase-mgba.c detached-bitmap-mode-cpu-phase.js
    node "$here/detached-blend-control-lanes.js" "$core"
    node "$here/detached-dma-disabled-control-lanes.js" "$core"
    # Tracks a known stock-vs-Java difference for reserved IE bits separately
    # from the strict assertions on pending IF and adjacent MMIO lanes.
    node "$here/detached-ie-if-pending-sequence.js" "$core"
fi
# Short newer cross-component contract gate; no game-specific fixtures.
if [[ $mode == core-contracts ]]; then
    node "$here/detached-arm-compare-shifter-stock.js" "$core"
    node "$here/detached-arm-test-shifter-stock.js" "$core"
    node "$here/detached-arm-block-alias-stock.js" "$core"
    node "$here/detached-arm-predicate-contract-stock.js" "$core"
    node "$here/detached-thumb-conditional-branch-stock.js" "$core"
    node "$here/detached-thumb-sp-adjust-stock.js" "$core"
    node "$here/detached-thumb-address-formation-stock.js" "$core"
    node "$here/detached-thumb-multiple-base-stock.js" "$core"
    node "$here/detached-thumb-high-cmp-stock.js" "$core"
    node "$here/detached-thumb-carry-arithmetic-stock.js" "$core"
    node "$here/detached-thumb-register-transfer-stock.js" "$core"
    oracle empty-ldm-mgba-oracle.c detached-empty-ldm-source-lanes.js
    oracle obj-live-flip-cpu-phase-mgba.c detached-obj-x-wrap-cpu-phase.js
    node "$here/detached-eeprom-page-readback.js" "$core"
    node "$here/detached-dma-zero-count.js" "$core"
fi
printf 'PASS detached stock mGBA smoke: %s\n' "$mode"
