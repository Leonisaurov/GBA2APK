#!/usr/bin/env bash
set -Eeuo pipefail
here=$(cd "$(dirname "$0")" && pwd)
repo=${1:-$(cd "$here/../.." && pwd)}
node=${NODE_CMD:-node}
java=${JAVA_CMD:-java}
javac=${JAVAC_CMD:-javac}
if command -v "$javac" >/dev/null; then
    compiler=("$javac")
else
    compiler=("$java" com.sun.tools.javac.Main)
fi
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
"$node" "$here/fixture-source.js" "$tmp/fixture.gba" "$tmp/scope.json"
printf '%s\n' '{"seeds":[],"relocations":[]}' >"$tmp/profile.json"
run() { "$node" "$repo/tools/recompiler.js" "$tmp/fixture.gba" 120 --profile "$tmp/profile.json" --no-cartridge "$@"; }
run --java-dir "$tmp/base"
run --java-dir "$tmp/scoped" --experimental-scoped-leaf "$tmp/scope.json"
"$node" -e 'let fs=require("fs");let j=JSON.parse(fs.readFileSync(process.argv[1]));j.fifoDeadline=true;fs.writeFileSync(process.argv[2],JSON.stringify(j));' "$tmp/scope.json" "$tmp/fifo.json"
run --java-dir "$tmp/fifo" --experimental-scoped-leaf "$tmp/fifo.json"
printf '%s\n' '{"seeds":[{"addr":"0x08000141","thumb":true}],"relocations":[]}' >"$tmp/forced.json"
if "$node" "$repo/tools/recompiler.js" "$tmp/fixture.gba" 120 --no-cartridge --profile "$tmp/forced.json" --java-dir "$tmp/bad-profile" \
    --experimental-scoped-leaf "$tmp/scope.json" >"$tmp/err" 2>&1; then
    echo 'unexpected accepted forced scope root' >&2; exit 1
fi
grep -q 'modo ordinario y perfil vacío' "$tmp/err"
# Unsupported transport combinations and an unproved receiver are rejected
# during generation instead of weakening the normal dispatch.
if run --java-dir "$tmp/bad-checkpoint" --cpu-checkpoints --experimental-scoped-leaf "$tmp/scope.json" >"$tmp/err" 2>&1; then
    echo 'unexpected accepted experimental checkpoint combination' >&2; exit 1
fi
grep -q 'modo ordinario y perfil vacío' "$tmp/err"
for timing in ordinary cart; do
    flags=()
    [[ $timing == ordinary ]] || flags+=(--cart-fetch-timing)
    if run --java-dir "$tmp/bad-combination" "${flags[@]}" --irq-timer-mmio-boundaries \
      --experimental-scoped-leaf "$tmp/scope.json" >"$tmp/err" 2>&1; then
        echo 'unexpected accepted timer/leaf combination' >&2; exit 1
    fi
    grep -q -- '--irq-timer-mmio-boundaries y --experimental-scoped-leaf son incompatibles' "$tmp/err"
    [[ ! -d $tmp/bad-combination ]]
done
"$node" -e 'let fs=require("fs");let j=JSON.parse(fs.readFileSync(process.argv[1]));j.row|=0x40000;fs.writeFileSync(process.argv[2],JSON.stringify(j));' "$tmp/scope.json" "$tmp/wrong.json"
if run --java-dir "$tmp/bad-row" --experimental-scoped-leaf "$tmp/wrong.json" >"$tmp/err" 2>&1; then
    echo 'unexpected accepted mirrored certified row' >&2; exit 1
fi
grep -q 'cierre experimental Thumb no comprobado' "$tmp/err"
rm "$tmp/fixture.gba"
sources=("$repo/java/src/com/gba2apk/game/"*.java "$repo/java/tests/Headless.java" "$here/EmittedLeafProbe.java")
build() { "${compiler[@]}" -source 8 -target 8 -d "$1" "$2/"*.java "${sources[@]}"; }
build "$tmp/base-classes" "$tmp/base"
build "$tmp/scoped-classes" "$tmp/scoped"
build "$tmp/fifo-classes" "$tmp/fifo"
"$java" -cp "$tmp/base-classes" com.gba2apk.game.EmittedLeafProbe "$tmp/state" baseline >"$tmp/base.log"
"$java" -cp "$tmp/scoped-classes" com.gba2apk.game.EmittedLeafProbe "$tmp/state" | tee "$tmp/scoped.log"
diff -u "$tmp/base.log" <(grep '^TIMING ' "$tmp/scoped.log")
"$java" -cp "$tmp/fifo-classes" com.gba2apk.game.EmittedLeafProbe "$tmp/state" fifo
echo 'PASS ordinary/default and private/opt-in synthetic runs retire identical blocks and cycles'
