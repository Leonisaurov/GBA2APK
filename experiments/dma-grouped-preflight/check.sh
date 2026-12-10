#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "$self/../..")
d=$(mktemp -d "${1:-${TMPDIR:-/tmp}}/grouped-dma.XXXXXX"); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
# The Java probe drives MMIO directly; the detached Program need only boot.
node - "$d/in.gba" <<'NODE'
const b=Buffer.alloc(0x200);
b.writeUInt32LE(0xea00002e,0);
b[0xb2]=0x96;
b.writeUInt32LE(0xeafffffe,0xc0);
require("node:fs").writeFileSync(process.argv[2],b);
NODE
timeout 25s node "$root/tools/recompiler.js" "$d/in.gba" 8 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/in.gba"
compiler=("${j}javac" --release 8)
if ! command -v "${compiler[0]}" >/dev/null; then
    compiler=("${j}java" -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8)
fi
timeout 40s "${compiler[@]}" -d "$d/cls" "$d/gen/"*.java "$root/java/src/com/gba2apk/game/"*.java "$self/Probe.java"
GBA2APK_REQUIRE_DETACHED=1 timeout 15s "${j}java" -Xmx256m -cp "$d/cls" com.gba2apk.game.Probe
