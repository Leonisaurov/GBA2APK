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
w(0xd4,0xea000001);    // B 0xe0, guest-side status loop
w(0xd8,0x04000128);    // SIOCNT
w(0xe0,0xe59f5018);    // LDR r5, SIOCNT
w(0xe4,0xe1d530b0);    // LDRH r3, [r5]
w(0xe8,0xe3130040);    // TST r3, #ERROR
w(0xec,0x13a0402a);    // MOVNE r4, #0x2a
w(0xf0,0x159f500c);    // LDRNE r5, WRAM error marker
w(0xf4,0x15c54000);    // STRBNE r4, [r5]
w(0xf8,0xeafffff8);    // B 0xe0
w(0x100,0x04000128);
w(0x104,0x020004a0);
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
