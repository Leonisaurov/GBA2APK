#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}java"
node - "$d/program.gba" <<'NODE'
const fs=require("node:fs"),b=Buffer.alloc(0x1000);
b.writeUInt32LE(0xea00002e,0);b[0xb2]=0x96;b.writeUInt32LE(0xeafffffe,0xc0);
fs.writeFileSync(process.argv[2],b);
NODE
node --max-old-space-size=256 "$root/tools/recompiler.js" "$d/program.gba" 15 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/program.gba"
node - "$d/gen/Program.java" <<'NODE'
const fs=require("node:fs"),p=process.argv[2],s=fs.readFileSync(p,"utf8");
const wanted="static int stringResourceByte(int address){return -1;}";
if(s.split(wanted).length!==2)throw Error("unexpected synthetic Program");
fs.writeFileSync(p,s.replace(wanted,"static int stringResourceByte(int address){return address==0x08000400?0x51:address==0x08000401?0x52:-1;}"));
NODE
"$j" -Xmx256m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 \
    -d "$d/classes" "$d/gen/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/Headless.java" "$here/Probe.java"
"$j" -Xmx128m -XX:ActiveProcessorCount=1 -cp "$d/classes" com.gba2apk.game.Probe "$d"
