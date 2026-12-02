#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
mkdir "$d/staged" "$d/fixtures" "$d/emitted"
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
bash "$root/factory/stage-compiler.sh" "$d/staged"
node "$root/factory/tests/check-module-closure.js" "$d/staged"
node "$root/factory/tests/check-halfword-pages.js"
node "$root/factory/tests/check-word-pages.js"
node "$root/factory/tests/check-pointer-pages.js"
node "$root/factory/tests/check-signed-rom-view.js"
node "$root/factory/tests/dense-halfword-fixture.js" "$d/fixtures"
node "$root/factory/tests/dense-word-fixture.js" "$d/fixtures"
bash "$root/java/check-owned-page-catalog.sh"
bash "$root/java/check-neighbor-tile-catalog.sh"
bash "$root/factory/check-scene-translation.sh"
node "$root/tools/tests/local-thumb-dispatch-fixture.js" "$d/fixtures"
node "$root/tools/tests/thumb-mask-switch.js" "$d/fixtures"
node "$root/tools/tests/bios-visual-fixture.js" "$d/fixtures"
node "$root/tools/tests/irq-bootstrap-fixture.js" "$d/fixtures"
node "$root/tools/tests/cpuset-bank-audit.js" "$d/fixtures"
node "$root/tools/tests/arm-predicated-adr-tail.js" --fixtures "$d/fixtures"
node "$root/tools/tests/save-media-evidence.js" "$d/fixtures"
node "$root/tools/tests/thumb-callback-catalog.js" "$d/fixtures"
node "$root/tools/tests/thumb-phase-chain.js"
node "$root/tools/tests/thumb-flag-dispatch.js" "$d/fixtures"
node "$root/tools/tests/thumb-signed-dispatch.js" "$d/fixtures"
node "$root/tools/tests/thumb-state-dispatch.js" "$d/fixtures"
node "$root/tools/tests/direct-sound-tables.js" "$d/fixtures"
node "$root/tools/tests/audio-player-descriptors.js" "$d/fixtures"
node "$root/tools/tests/audio-sequence-template.js" "$d/fixtures"
node "$root/tools/tests/dma-arm-bank.js" "$d/fixtures"
node "$root/tools/tests/thumb-copy-loop-bank.js" "$d/fixtures"
node "$root/tools/tests/stack-flash-reader.js" "$d/fixtures"
node "$root/tools/tests/flash-catalog.js" "$d/fixtures"
node "$root/tools/tests/vram-offset-bios.js" "$d/fixtures"
node "$root/tools/tests/palette-buffer-copy.js" "$d/fixtures"
node "$root/tools/tests/luma-palette.js" "$d/fixtures"
node "$root/tools/tests/oam-template.js" "$d/fixtures"
node "$root/tools/tests/sprite-reset-template.js" "$d/fixtures"
node "$root/tools/tests/save-section-layout.js" "$d/fixtures"
node "$root/tools/tests/stack-flash-loops.js" "$d/fixtures"
node "$root/tools/tests/bg-layer-layout.js" "$d/fixtures"
node "$root/tools/tests/heap-lz77-assets.js" "$d/fixtures"
node "$root/tools/tests/status-pool-switch.js" "$d/fixtures"
node "$root/tools/tests/window-layout.js" "$d/fixtures"
node "$root/tools/tests/window-template.js" "$d/fixtures"
node "$root/tools/tests/menu-text-lowering.js" "$d/fixtures"
node "$root/tools/tests/window-decoration.js" "$d/fixtures"
node "$root/tools/tests/frame-skin-catalog.js" "$d/fixtures"
node "$root/tools/tests/wram-member-bios.js" "$d/fixtures"
node "$root/tools/tests/song-catalog.js" "$d/fixtures"
node "$root/tools/tests/mp2k-track.js"
node "$root/tools/tests/mp2k-driver.js" "$d/fixtures"
node "$root/tools/tests/mp2k-voices.js" "$d/fixtures"
node "$root/tools/tests/compressed-sprite-sheets.js" "$d/fixtures"
node "$root/tools/tests/sprite-palette-catalog.js" "$d/fixtures"
node "$root/tools/tests/sprite-layout.js" "$d/fixtures"
node "$root/tools/tests/sprite-coordinates.js" "$d/fixtures"
node "$root/tools/tests/sprite-animations.js" "$d/fixtures"
node "$root/tools/tests/obj-pivot-layout.js" "$d/fixtures"
node "$root/tools/tests/obj-allocation-sizes.js" "$d/fixtures"
node "$root/tools/tests/q8-sine.js" "$d/fixtures"
node "$root/tools/tests/q12-sine.js"
node "$root/tools/tests/maxmod-mas-rows.js"
node "$root/tools/tests/maxmod-mas-arpeggio-provenance.js"
node "$root/tools/tests/maxmod-event-sites.js"
mkdir -p "$d/maxmod-event-fixture"
node "$root/tools/tests/maxmod-event-lowering.js" "$d/maxmod-event-fixture"
"${j}javac" --release 8 -d "$d/maxmod-event-fixture" "$d/maxmod-event-fixture/"*.java
"${j}java" -cp "$d/maxmod-event-fixture" com.gba2apk.game.MaxmodEventProbe
mkdir -p "$d/maxmod-directory-fixture"
node "$root/tools/tests/maxmod-mas-directory.js" "$d/maxmod-directory-fixture"
"${j}javac" --release 8 -d "$d/maxmod-directory-fixture" "$d/maxmod-directory-fixture/"*.java
"${j}java" -cp "$d/maxmod-directory-fixture" com.gba2apk.game.MaxmodDirectoryProbe
mkdir -p "$d/maxmod-instrument-fixture"
node "$root/tools/tests/maxmod-mas-instrument.js" "$d/maxmod-instrument-fixture"
"${j}javac" --release 8 -d "$d/maxmod-instrument-fixture" "$d/maxmod-instrument-fixture/"*.java
"${j}java" -cp "$d/maxmod-instrument-fixture" com.gba2apk.game.MaxmodInstrumentProbe
mkdir -p "$d/maxmod-sample-fixture"
node "$root/tools/tests/maxmod-mas-sample.js" "$d/maxmod-sample-fixture"
"${j}javac" --release 8 -d "$d/maxmod-sample-fixture" "$d/maxmod-sample-fixture/"*.java
"${j}java" -cp "$d/maxmod-sample-fixture" com.gba2apk.game.MaxmodSampleProbe
bash "$root/java/check-compact-action-lists.sh"
mkdir -p "$d/maxmod-pitch-fixture"
node "$root/tools/tests/maxmod-pitch.js" "$d/maxmod-pitch-fixture"
"${j}javac" --release 8 -d "$d/maxmod-pitch-fixture" "$d/maxmod-pitch-fixture/"*.java
"${j}java" -cp "$d/maxmod-pitch-fixture" com.gba2apk.game.MaxmodPitchProbe
mkdir -p "$d/maxmod-effect-memory-fixture"
node "$root/tools/tests/maxmod-effect-memory.js" "$d/maxmod-effect-memory-fixture"
"${j}javac" --release 8 -d "$d/maxmod-effect-memory-fixture" "$d/maxmod-effect-memory-fixture/"*.java
"${j}java" -cp "$d/maxmod-effect-memory-fixture" com.gba2apk.game.MaxmodEffectMemoryProbe
mkdir -p "$d/maxmod-pcm-fixture"
node "$root/tools/tests/maxmod-msl-pcm.js" "$d/maxmod-pcm-fixture"
"${j}javac" --release 8 -d "$d/maxmod-pcm-fixture" "$d/maxmod-pcm-fixture/"*.java
"${j}java" -cp "$d/maxmod-pcm-fixture" com.gba2apk.game.MaxmodPcmProbe
bash "$root/java/check-thumb-crt-callbacks.sh" --fixtures "$d/fixtures"
bash "$root/java/check-crt-word-copy.sh" --fixtures "$d/fixtures"
node "$root/tools/tests/crt-zero.js" "$d/fixtures"
node "$root/tools/tests/crt-partial.js" "$d/fixtures"
node "$root/tools/tests/crt-executable-banks.js" "$d/fixtures"
node "$root/tools/tests/crt-irq-root.js" "$d/fixtures"
node "$root/tools/tests/late-ram-copy.js" "$d/fixtures"
node "$root/tools/tests/ram-copy-diamond.js" "$d/fixtures"
node "$root/tools/tests/irq-dynamic-bank.js" "$d/fixtures"
node "$root/tools/tests/bounded-scalar-fields.js" "$d/fixtures"
node "$root/tools/tests/string-pointer-copies.js" "$d/fixtures"
node "$root/tools/tests/scoped-string-copies.js" "$d/fixtures"
node "$root/tools/tests/string-consumer-literals.js" "$d/fixtures"
node "$root/tools/tests/tagged-slice-descriptors.js" "$d/fixtures"
node "$root/tools/tests/tagged-slice-descriptors.js" "$d/fixtures" --tiles
node "$root/tools/tests/tagged-slice-descriptors.js" "$d/fixtures" --tiles --extended
node "$root/tools/tests/computed-bucket-vtables.js" "$d/fixtures"
node "$root/tools/tests/paired-fifo-offsets.js" "$d/fixtures"
node "$root/tools/tests/paired-tile-layout-tables.js" "$d/fixtures"
node "$root/tools/tests/tile-upload-dimensions.js" "$d/fixtures"
node "$root/tools/tests/crt-resource-audit.js" --reentrancy "$d/fixtures"
node "$root/tools/tests/dma-arm-stm-fixture.js" "$d/fixtures"
node "$root/factory/tests/shim-parity.js" "$d/staged" "$d/fixtures" "$d/emitted" --discard-verified-node
"${j}javac" --release 8 -d "$d/classes" "$root/factory/src/com/gba2apk/factory/CompilerFiles.java" \
  "$root/factory/tests/CompilerFilesTest.java"
"${j}java" -cp "$d/classes" com.gba2apk.factory.CompilerFilesTest "$d/staged" "$d/emitted/shim" "$d/accepted"

for id in 0 1; do
  name="bounded-scalar-$id"
  read -r -a expected < "$d/fixtures/$name.expected"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BoundedScalarFieldsProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.BoundedScalarFieldsProbe "${expected[@]}"
done
for id in 0 1; do
  name="string-table-$id"
  read -r -a expected < "$d/fixtures/$name.expected"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/StringPointerCopiesProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.StringPointerCopiesProbe "${expected[@]}"
done
for id in 0 1; do
  name="callbacks-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbCallbackCatalogProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.ThumbCallbackCatalogProbe "${expected[@]}"
done
for id in 0 1; do
  name="direct-sound-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/DirectSoundTableProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.DirectSoundTableProbe "${expected[@]}"
done
for id in 0 1 2 3; do
  name="audio-player-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/AudioPlayerDescriptorProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.AudioPlayerDescriptorProbe "${expected[@]}"
done
for id in 0 1 2 3; do
  name="audio-sequence-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/AudioSequenceTemplateProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.AudioSequenceTemplateProbe "${expected[@]}"
done
for id in 0 1; do
  name="dma-arm-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/DmaArmBankProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.DmaArmBankProbe "${expected[@]}"
done
for id in 0 1; do
  name="thumb-loop-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbCopyLoopBankProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.ThumbCopyLoopBankProbe "${expected[@]}"
done
for id in 0 1; do
  name="stack-reader-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/StackFlashReaderProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.StackFlashReaderProbe "${expected[@]}"
done
for id in 0 1; do
  name="flash-catalog-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/FlashCatalogProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.FlashCatalogProbe "${expected[@]}"
done
for id in 0 1 2 3; do
  name="pool-switch-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/PooledThumbDispatchProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.PooledThumbDispatchProbe strict "$d/fixtures/$name.gba" "${expected[@]}"
done
for id in 0 1; do
  name="vram-offset-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/VramOffsetBiosProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.VramOffsetBiosProbe "${expected[@]}"
done
for id in 0 1 2 3; do
  name="palette-buffer-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/PaletteBufferCopyProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.PaletteBufferCopyProbe "${expected[@]}"
done
for id in 0 1; do
  name="oam-template-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/OamTemplateProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.OamTemplateProbe "${expected[@]}"
done
for id in 0 1; do
  name="sprite-reset-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/SpriteResetTemplateProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.SpriteResetTemplateProbe "${expected[@]}"
done
for id in 0 1; do
  name="save-sections-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/SaveSectionLayoutProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.SaveSectionLayoutProbe "${expected[@]}"
done
for id in 0 1; do
  name="stack-loops-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/StackFlashLoopsProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.StackFlashLoopsProbe "${expected[@]}"
done
for id in 0 1; do
  name="bg-layers-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BgLayerLayoutProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.BgLayerLayoutProbe "${expected[@]}"
done
for id in 0 1 2 3; do
  name="heap-lz-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/HeapLz77AssetsProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.HeapLz77AssetsProbe "${expected[@]}"
done
for id in 0 1; do
  name="status-pool-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/StatusPoolDispatchProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.StatusPoolDispatchProbe "$d/fixtures/$name.gba" "${expected[@]}"
done
for id in 0 1; do
  name="window-layout-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/WindowLayoutProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.WindowLayoutProbe "${expected[@]}"
done
for id in 0 1; do
  name="wram-member-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/WramMemberBiosProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.WramMemberBiosProbe "${expected[@]}"
done
for id in 0 1; do
  name="tile-loader-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/TileLoaderProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.TileLoaderProbe "${expected[@]}"
done
for id in 0 1; do
  name="vram-base-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/VramBaseBiosProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.VramBaseBiosProbe "${expected[@]}"
done
for id in 0 1; do
  name="song-catalog-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/SongCatalogProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.SongCatalogProbe "${expected[@]}"
done
for id in 0 1; do
  name="sprite-sheets-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/CompressedSpriteSheetsProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.CompressedSpriteSheetsProbe "${expected[@]}"
done
for id in 0 1; do
  name="sprite-split-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/SplitSpriteLoaderProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.SplitSpriteLoaderProbe "${expected[@]}"
done
for id in 0 1 2 3; do
  name="palette-compressed-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root/java/src/com/gba2apk/game/"*.java "$root/java/tests/CompressedPaletteProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.CompressedPaletteProbe "${expected[@]}"
done
for id in 0 1; do
  name="sprite-palettes-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/SpritePaletteCatalogProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.SpritePaletteCatalogProbe "${expected[@]}"
done
for id in 0 1; do
  name="sprite-layout-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/SpriteLayoutProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.SpriteLayoutProbe "${expected[@]}"
  actor="$d/fixtures/actor-template-$id"
  read -r -a expected < "$actor/expected"
  "${j}javac" --release 8 -cp "$d/$name" -d "$actor" "$actor/NativeSpriteLayout.java" "$root/java/tests/ActorStackTemplateProbe.java"
  "${j}java" -cp "$actor:$d/$name" com.gba2apk.game.ActorStackTemplateProbe "${expected[@]}"
done
for id in 0 1; do
  name="obj-pivot-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ObjPivotLayoutProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.ObjPivotLayoutProbe "${expected[@]}"
done
for id in 0 1 2; do
  name="obj-alloc-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ObjAllocationSizesProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.ObjAllocationSizesProbe "${expected[@]}"
done
for id in 0 1; do
  name="sprite-animations-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/SpriteAnimationProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.SpriteAnimationProbe "${expected[@]}"
done
for id in 0 1; do
  name="q8-sine-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Q8SineProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.Q8SineProbe "${expected[@]}"
done
for id in 0 1; do
  name="thumb-flag-dispatch-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbFlagDispatchProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.ThumbFlagDispatchProbe "${expected[@]}"
done
for id in 0 1 2 3; do
  name="mp2k-driver-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Mp2kDriverProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.Mp2kDriverProbe "${expected[@]}"
done
for id in 0 1; do
  name="mp2k-voice-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Mp2kVoiceProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.Mp2kVoiceProbe "${expected[@]}"
done
node "$root/tools/tests/mp2k-mixer.js" "$d/pcm-wave"
"${j}javac" --release 8 -d "$d/mp2k-mixer" "$d/pcm-wave/"*.java \
  "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Mp2kMixerProbe.java"
"${j}java" -cp "$d/mp2k-mixer" com.gba2apk.game.Mp2kMixerProbe
for id in 0 1; do
  name="thumb-signed-dispatch-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbSignedDispatchProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.ThumbSignedDispatchProbe "${expected[@]}"
done
for id in 0 1; do
  name="sprite-coordinates-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/SpriteCoordinatesProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.SpriteCoordinatesProbe "${expected[@]}"
done
for id in 0 1; do
  name="thumb-state-dispatch-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbStateDispatchProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.ThumbStateDispatchProbe "${expected[@]}"
done
for id in 0 1; do
  name="luma-palette-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/LumaPaletteProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.LumaPaletteProbe "${expected[@]}"
done
for id in 0 1 2; do
  name="thumb-mask-switch-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbMaskSwitchProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.ThumbMaskSwitchProbe "${expected[@]}"
done
for id in 0 1; do
  name="frame-skin-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/FrameSkinProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.FrameSkinProbe "${expected[@]}"
done
for id in 0 1; do
  name="window-decoration-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/WindowDecorationProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.WindowDecorationProbe "${expected[@]}"
done
for id in 0 1; do
  name="window-template-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/WindowTemplateProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.WindowTemplateProbe "${expected[@]}"
done
for id in 0 1; do
  name="menu-text-$id"
  read -r -a expected < "$d/fixtures/$name.expect"
  "${j}javac" --release 8 -d "$d/$name" "$d/emitted/shim/$name/"*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/MenuTextProbe.java"
  "${j}java" -cp "$d/$name" com.gba2apk.game.MenuTextProbe "${expected[@]}"
done
