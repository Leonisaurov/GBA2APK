#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf -- "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/link.gba" <<'JS'
const b=Buffer.alloc(2048),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
w(0,0xea00002e);b[0xb2]=0x96;
w(0xc0,0xe59f1010);    // LDR r1, [pc,#16]
w(0xc4,0xe1c100b2);    // STRH r0,[r1,#2] (SIOMLT_SEND)
w(0xc8,0xea000000);    // B 0xd0, separate entry for a second transfer
w(0xd0,0xe1c120b0);    // STRH r2,[r1] (SIOCNT)
w(0xd4,0xeafffffe);    // B . while polling via Game's dispatch boundary
w(0xd8,0x04000128);    // SIOCNT
require("node:fs").writeFileSync(process.argv[2],b);
JS
node "$root/tools/recompiler.js" "$d/link.gba" 80 --java-dir "$d/g" --profile "$root/tools/profile-empty.json" --no-cartridge
"${j}javac" --release 8 -d "$d/c" "$d/g/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/MultiplayerGameProbe.java" "$root/java/tests/VirtualMultiplayerCable.java" \
    "$root/java/tests/Headless.java" "$root/java/state/com/gba2apk/game/InstantSlots.java"
rm "$d/link.gba"
timeout 30 "${j}java" -cp "$d/c" com.gba2apk.game.MultiplayerGameProbe "$d"
if [[ ${1:-} == --checkpoint ]]; then
    timeout 30 "${j}java" -cp "$d/c" com.gba2apk.game.MultiplayerGameProbe --checkpoint "$d"
fi
