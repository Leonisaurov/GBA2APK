#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/p.gba" <<'JS'
const fs=require("node:fs"),b=Buffer.alloc(0x100);
b.writeUInt32LE(0xea00002e);b.writeUInt32LE(0xeafffffe,0xc0);b[0xb2]=0x96;
fs.writeFileSync(process.argv[2],b);
JS
node "$root/tools/recompiler.js" "$d/p.gba" 10 --java-dir "$d/g" --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/c" "$d/g/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BgMosaicProbe.java" "$root/java/tests/GreenSwapRasterProbe.java" "$root/java/tests/TextScrollRasterProbe.java" "$root/java/tests/AffineScrollRasterProbe.java" "$root/java/tests/WindowRasterProbe.java" "$root/java/tests/BlendRasterProbe.java" "$root/java/tests/ObjectWindowProbe.java" "$root/java/tests/ObjectHorizontalMosaicProbe.java"
rm "$d/p.gba"
"${j}java" -cp "$d/c" com.gba2apk.game.BgMosaicProbe
"${j}java" -cp "$d/c" com.gba2apk.game.GreenSwapRasterProbe
"${j}java" -cp "$d/c" com.gba2apk.game.TextScrollRasterProbe
"${j}java" -cp "$d/c" com.gba2apk.game.AffineScrollRasterProbe
"${j}java" -cp "$d/c" com.gba2apk.game.WindowRasterProbe
"${j}java" -cp "$d/c" com.gba2apk.game.BlendRasterProbe
"${j}java" -cp "$d/c" com.gba2apk.game.ObjectWindowProbe
"${j}java" -cp "$d/c" com.gba2apk.game.ObjectHorizontalMosaicProbe
