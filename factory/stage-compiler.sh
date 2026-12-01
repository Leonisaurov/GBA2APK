#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# == 1 && -d "$1" ]] || { echo "Uso: $0 directorio-existente" >&2; exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
cp "$root/factory/node-shim.js" "$root"/tools/{arm.js,recompiler.js,java_backend.js,exec_seeds.json,iwram_relocs.json,halfword-candidates.js,find-pcm-loaders.js,pcm-lowering.js,video-lowering.js,irq-table-lowering.js,crt-resource-audit.js,thumb-crt-callbacks.js,copied-interworking-proof.js,record-cursor-lowering.js,mono-glyph-lowering.js,local-arm-dispatch.js,local-thumb-dispatch.js,bios-visual-lowering.js,irq-bootstrap-lowering.js,cpuset-bank-audit.js,thumb-callback-catalog.js,thumb-task-flow.js,thumb-enum-tables.js,ram-mixer-tables.js,direct-sound-tables.js,audio-player-descriptors.js,audio-sequence-template.js,dma-arm-bank.js,thumb-copy-loop-bank.js,stack-flash-reader.js,flash-catalog.js,palette-buffer-copy.js,oam-template.js,sprite-reset-template.js,save-section-layout.js,stack-flash-loops.js,bg-layer-layout.js,heap-lz77-assets.js,window-layout.js,song-catalog.js,compressed-sprite-sheets.js,sprite-palette-catalog.js,sprite-layout.js,obj-pivot-layout.js,sprite-animations.js,q8-sine-lowering.js,mp2k-track.js,mp2k-driver-lowering.js,mp2k-voices.js,frame-skin-catalog.js,menu-text-lowering.js} "$1/"
cp "$root"/factory/snek-{pcm,video}.txt "$1/"
cp "$root/tools/profile-empty.json" "$1/profile.json"
