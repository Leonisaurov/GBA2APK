#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=${1:-$(cd "$here/../.." && pwd)}
node=${NODE_CMD:-node}
java=${JAVA_CMD:-java}
javac=${JAVAC_CMD:-javac}
if command -v "$javac" >/dev/null; then compiler=("$javac"); else compiler=("$java" com.sun.tools.javac.Main); fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"$node" "$here/fixture-source.js" "$tmp/fixture.gba" "$tmp/scope.json" frame
printf '%s\n' '{"seeds":[],"relocations":[]}' >"$tmp/profile.json"
run() { "$node" "$repo/tools/recompiler.js" "$tmp/fixture.gba" 120 --profile "$tmp/profile.json" --no-cartridge "$@"; }
alter(){ "$node" -e 'let fs=require("fs");let j=JSON.parse(fs.readFileSync(process.argv[1]));Object.assign(j,JSON.parse(process.argv[3]));fs.writeFileSync(process.argv[2],JSON.stringify(j));' "$tmp/scope.json" "$tmp/$1.json" "$2"; }
alter fifo '{"fifoDeadline":true}'
alter invalid '{"denyEdge":[134218049,134218049]}'
if run --java-dir "$tmp/invalid" --experimental-scoped-leaf "$tmp/invalid.json" >"$tmp/err" 2>&1; then
    echo "unexpected accepted forged edge" >&2; exit 1
fi
grep -q 'cierre experimental Thumb no comprobado' "$tmp/err"
run --java-dir "$tmp/baseline"
run --java-dir "$tmp/scoped" --experimental-scoped-leaf "$tmp/scope.json"
run --java-dir "$tmp/fifo" --experimental-scoped-leaf "$tmp/fifo.json"
"$node" -e 'let fs=require("fs"),b=fs.readFileSync(process.argv[1]);b.writeUInt16LE(0xd1db,0x146);fs.writeFileSync(process.argv[1],b);' "$tmp/fixture.gba"
if run --java-dir "$tmp/escape" --experimental-scoped-leaf "$tmp/scope.json" >"$tmp/err" 2>&1; then
    echo "unexpected accepted private branch to public code" >&2; exit 1
fi
grep -q 'cierre experimental Thumb no comprobado' "$tmp/err"
rm "$tmp/fixture.gba"
for mode in baseline scoped fifo; do
    "${compiler[@]}" -source 8 -target 8 -d "$tmp/$mode-classes" "$tmp/$mode/"*.java "$repo/java/src/com/gba2apk/game/"*.java "$repo/java/tests/Headless.java" "$here/EmittedFrameProbe.java"
    "$java" -cp "$tmp/$mode-classes" com.gba2apk.game.EmittedFrameProbe "$mode" "$tmp/frame.state" | tee "$tmp/$mode.log"
    if [[ $mode == scoped ]]; then diff -u "$tmp/baseline.log" <(grep '^TIMING ' "$tmp/$mode.log"); fi
done
echo "PASS normal recompiler and opt-in private frame agree at authorized return"
