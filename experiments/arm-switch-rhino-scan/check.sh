#!/usr/bin/env bash
set -Eeuo pipefail
usage() { echo "Usage: $0 /trusted/babel.js /trusted/rhino.jar [candidate root with arm-bounded-proof.js]" >&2; exit 2; }
[[ $# == 2 || $# == 3 ]] || usage
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(realpath "${3:-$here/../..}")
babel=$(realpath -e "$1")
rhino=$(realpath -e "$2")
# Match the exact Factory pins. Never download or execute an unverified asset.
printf '%s  %s\n' \
  7acf405141ca9e611b6d40aeef52071432d5f387cf906fc3556fb9f0b1a28601 "$babel" \
  e7ff37ec00b4c19ea16f42b5b3a601616d559dbb76e65bc9d094bd6bda2a925d "$rhino" | sha256sum -c -
w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
mkdir "$w"/{stage,classes,fixtures}
bash "$root/factory/stage-compiler.sh" "$w/stage"
node "$root/factory/lower-bundle-syntax.js" "$w/stage" "$babel"
node "$root/experiments/compiler-switch-holdout/arm-bounded-proof.js" "$w/fixtures"
node - "$w/fixtures" <<'NODE'
const fs=require("node:fs"),d=process.argv[2],seed=fs.readFileSync(d+"/arm-switch-0.gba");
let count=0;
for(let i=0xc0;i+4<=seed.length;i+=4)
    if((seed.readUInt32LE(i)&0x0e000000)===0x0a000000)count++;
const span=524288-count,bytes=Buffer.alloc(seed.length+4*span+4);
seed.copy(bytes);
fs.writeFileSync(d+"/sparse.gba",bytes);
for(let i=0;i<span;i++)bytes.writeUInt32LE(0xeb000000,seed.length+4*i);
const last=bytes.length-8;
bytes.writeUInt32LE((0xea000000|(((0x110-last-8)>>2)&0xffffff))>>>0,last);
fs.writeFileSync(d+"/dense.gba",bytes);
bytes.writeUInt32LE(0xeb000000,bytes.length-4);
fs.writeFileSync(d+"/overflow.gba",bytes);
NODE
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
"${j}javac" --release 8 -cp "$rhino" -d "$w/classes" "$here/RhinoArmBench.java"
run() {
    timeout --kill-after=2s 35s "${j}java" -Xms16m -Xmx128m -cp "$rhino:$w/classes" RhinoArmBench "$w/stage" "$w/fixtures/$1.gba" "$2" "$3";
}
run sparse sparse '{"n":1,"why":null,"sites":[[134218000,false]]}'
run dense dense '{"n":1,"why":null,"sites":[[134218000,true]]}'
run overflow overflow '{"n":0,"why":"arm-switch-match-cap","sites":[]}'
run arm-switch-0 ordinary '(unused)'
