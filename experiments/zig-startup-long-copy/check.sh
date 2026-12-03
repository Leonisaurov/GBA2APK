#!/usr/bin/env bash
set -Eeuo pipefail
root="$(cd "${1:?usage: check.sh GBA2APK_ROOT}" && pwd)"
here="$(cd "$(dirname "$0")" && pwd)"
d="$(mktemp -d)"
trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/stub.gba" <<'JS'
const b=Buffer.alloc(2048); b.writeUInt32LE(0xea00002e,0); b[0xb2]=0x96; b.writeUInt32LE(0xeafffffe,0xc0);require('node:fs').writeFileSync(process.argv[2],b);
JS
timeout 15 node "$root/tools/recompiler.js" "$d/stub.gba" 16 --profile "$root/tools/profile-empty.json" --no-cartridge --java-dir "$d/gen"
rm "$d/stub.gba"
timeout 10 node "$here/long-copy.js" "$d"
timeout 25 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$root/java/src/com/gba2apk/game/"*.java "$d/"*.java
for i in 0 1 2 3; do timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.MixedLength$i; done
