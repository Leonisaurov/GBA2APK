#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/fixture.gba" <<'JS'
const b=Buffer.alloc(2048),w=(at,v)=>b.writeUInt32LE(v>>>0,at);
w(0,0xea00002e);b[0xb2]=0x96;
[
0xe59f1020, 0xe59f2020, 0xe59f3020, // KEYINPUT, VRAM, work RAM
0xe1d100b0, 0xe3100001,              // ldrh/test A
0x03a0401f, 0x13a04000,              // red if pressed, otherwise black
0xe1c240b0, 0xe5834000, 0xeafffff8   // store VRAM and data, then repeat
].forEach((v,i)=>w(0xc0+4*i,v));
w(0xe8,0x04000130);w(0xec,0x06000000);w(0xf0,0x02000000);
require("node:fs").writeFileSync(process.argv[2],b);
JS
node "$root/tools/recompiler.js" "$d/fixture.gba" 32 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java \
 "$root/java/state/com/gba2apk/game/InstantSlots.java" "$root/java/tests/Headless.java" "$root/java/tests/MidframeHardwareReplayProbe.java"
rm "$d/fixture.gba"
timeout 20 "${j}java" -cp "$d/classes" com.gba2apk.game.MidframeHardwareReplayProbe "$d"
for step in capture replay; do
 timeout 20 "${j}java" -cp "$d/classes" com.gba2apk.game.MidframeHardwareReplayProbe "$d" "$step"
done
