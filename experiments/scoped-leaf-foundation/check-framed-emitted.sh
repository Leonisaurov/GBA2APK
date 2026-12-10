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
"$node" "$here/fixture-source.js" "$tmp/fixture.gba" "$tmp/scope.json" "${2:-frame}"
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
if [[ ${2:-frame} == nested ]]; then
    # Restore original, then replace the child store by an overlapping slot
    # write and require the independent leaf proof—not the runtime—to refuse.
    "$node" "$here/fixture-source.js" "$tmp/fixture.gba" "$tmp/scope.json" nested
    "$node" -e 'let fs=require("fs"),b=fs.readFileSync(process.argv[1]);b.writeUInt16LE(0x6042,0x182);fs.writeFileSync(process.argv[1],b);' "$tmp/fixture.gba"
    alter bad-effects '{"writes":[[4,12]]}'
    if run --java-dir "$tmp/bad-leaf" --experimental-scoped-leaf "$tmp/bad-effects.json" >"$tmp/err" 2>&1; then
        echo "unexpected accepted independent child effect on callback slot" >&2; exit 1
    fi
    grep -q 'cierre experimental Thumb no comprobado' "$tmp/err"
fi
if [[ ${2:-frame} == writer ]]; then
    "$node" "$here/fixture-source.js" "$tmp/fixture.gba" "$tmp/scope.json" writer
    # Same public route and same literal, but no write to the authorized slot.
    "$node" -e 'let fs=require("fs"),b=fs.readFileSync(process.argv[1]);b.writeUInt16LE(0x6081,0x1a2);fs.writeFileSync(process.argv[1],b);' "$tmp/fixture.gba"
    if run --java-dir "$tmp/wrong-writer" --experimental-scoped-leaf "$tmp/scope.json" >"$tmp/err" 2>&1; then
        echo "unexpected accepted writer to another slot" >&2; exit 1
    fi
    grep -q 'cierre experimental Thumb no comprobado' "$tmp/err"
fi
rm "$tmp/fixture.gba"
for mode in baseline scoped fifo; do
    "${compiler[@]}" -source 8 -target 8 -d "$tmp/$mode-classes" "$tmp/$mode/"*.java "$repo/java/src/com/gba2apk/game/"*.java "$repo/java/tests/Headless.java" "$here/EmittedFrameProbe.java"
    "$java" -cp "$tmp/$mode-classes" com.gba2apk.game.EmittedFrameProbe "$mode" "$tmp/frame.state" "${2:-frame}" | tee "$tmp/$mode.log"
    if [[ $mode == scoped ]]; then diff -u "$tmp/baseline.log" <(grep '^TIMING ' "$tmp/$mode.log"); fi
done
echo "PASS normal recompiler and opt-in private frame agree at authorized return"
