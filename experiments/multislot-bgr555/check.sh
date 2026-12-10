#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd);root=$(cd "$here/../.." && pwd)
node=${NODE_CMD:-node};java=${JAVA_CMD:-java};javac=${JAVAC_CMD:-javac}
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
for x in packed-tile-pair-copy bgr555-partial-palette; do "$node" "$root/tools/tests/$x.js" "$d";done
mode=${1:-after}
"$node" "$here/fixture.js" "$d" "$mode"
run(){
    local id=$1 route=$2 input=$3; shift 3
    local dst="$d/$route-$id"
    "$node" "$root/tools/recompiler.js" "$input" 180 --java-dir "$dst" --profile "$root/tools/profile-empty.json" "$@" >&2
    "$javac" --release 8 -d "$dst/classes" "$dst/"*.java "$root"/java/src/com/gba2apk/game/*.java \
        "$root/java/tests/PartialBgr555Probe.java" "$here/Probe.java"
    read -r -a bits < "$d/multi-$id.expect"
    if [[ $route == detached ]]; then rm "$input"; fi
    "$java" -cp "$dst/classes" com.gba2apk.game.Probe "$input" "${bits[@]}"
}
if [[ "$mode" == before ]];then
    if run 0 detached "$d/multi-0.gba" --no-cartridge --typed-crt >"$d/failure" 2>&1; then
        echo 'Unexpected unmodified detach success' >&2;exit 1
    fi
    grep -a 'lectura de cartucho no traducida' "$d/failure"
    exit
fi
for i in 0 1 2; do
    run "$i" detached "$d/multi-$i.gba" --no-cartridge --typed-crt >"$d/test"
    run "$i" reference "$d/multi-$i.ref" >"$d/ref"
    diff -u "$d/test" "$d/ref"
    cat "$d/test"
done
echo 'PASS 3 detached palettes versus cartridge-backed original ARM and 512 halfword canaries each'
