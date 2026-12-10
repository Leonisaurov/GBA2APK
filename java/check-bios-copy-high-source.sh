#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/guest.gba" <<'JS'
const b=Buffer.alloc(0x800); b[0xb2]=0x96;
b.writeUInt32LE(0xea00002e);
[0xe3570000,0x0f0b0000,0x1f0c0000,0xeafffffe].forEach((v,i)=>b.writeUInt32LE(v,0xc0+4*i));
require('fs').writeFileSync(process.argv[2],b);
JS
node "$root/tools/recompiler.js" "$d/guest.gba" 128 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge >/dev/null
sources=("$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/BiosCopyHighGuard.java")
if command -v "${j}javac" >/dev/null; then
    "${j}javac" --release 8 -d "$d/classes" "${sources[@]}"
else
    "${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$d/classes" "${sources[@]}"
fi
rm "$d/guest.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.BiosCopyHighGuard
