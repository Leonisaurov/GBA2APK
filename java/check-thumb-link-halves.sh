#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node - "$d/split.gba" <<'JS'
const b=Buffer.alloc(1024);
const w=(p,v)=>b.writeUInt32LE(v,p),h=(p,v)=>b.writeUInt16LE(v,p);
w(0,0xea00007e);b[0xb2]=0x96;
w(0x200,0xe59f0000); w(0x204,0xe12fff10); w(0x208,0x08000221);
[0xf001,0x4674,0xf7ff,0x4675,0x2fab,0xd009,0xf000,0xe000,0x46c0,
    0xf808,0x275a,0xe7fe].forEach((v,i)=>h(0x220+2*i,v));
h(0x240,0x4676); h(0x242,0x4770);
require("node:fs").writeFileSync(process.argv[2],b);
JS
node "$root/tools/recompiler.js" "$d/split.gba" 100 --java-dir "$d/gen" --profile "$root/tools/profile-empty.json" --no-cartridge --audit "$d/audit.json"
node - "$d/audit.json" "$d/split.gba" "$root" <<'JS'
const assert=require("node:assert/strict"),a=require(process.argv[2]);
const h=a.coverage.indirectTransfers.thumbLinkHalves;
assert.deepEqual(h.examples,[{producer:0x0800022c,suffix:0x08000232,target:0x08000241,form:"direct-branch"}]);
assert.equal(h.provenIncomingLinks,1);
assert.equal(h.suffixSitesWithProvenIncomingLink,1);
const fs=require("node:fs"),b=fs.readFileSync(process.argv[3]),
    p=require(process.argv[4]+"/tools/local-thumb-dispatch").splitThumbLink;
const path=new Set([0x0800022c,0x0800022e]);
assert.equal(p(b,0x22e,new Set([0x0800022e])),null);
assert.equal(p(b,0x232,path),null); // no connected sequential producer
const raw=Buffer.from(b);
raw.writeUInt16LE(0x46c0,0x22e);
assert.deepEqual(p(raw,0x232,new Set([...path,0x08000230,0x08000232])),
    {producer:0x0800022c,suffix:0x08000232,target:0x08000241,form:"linear"});
raw.writeUInt16LE(0x4686,0x230); // may overwrite the link
assert.equal(p(raw,0x232,new Set([...path,0x08000230,0x08000232])),null);
const out=Buffer.from(b);out.writeUInt16LE(0xf001,0x22c);
assert.equal(p(out,0x22e,path),null);
JS
"${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/ThumbLinkHalvesProbe.java"
rm "$d/split.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.ThumbLinkHalvesProbe
