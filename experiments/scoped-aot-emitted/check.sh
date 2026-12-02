#!/usr/bin/env bash
set -Eeuo pipefail
d=$(cd "$(dirname "$0")" && pwd)
root=${1:-$(cd "$d/../.." && pwd)}
node_cmd=${NODE_CMD:-node}
java_cmd=${JAVA_CMD:-java}
javac_cmd=${JAVAC_CMD:-javac}
javac_flags=(-source 8 -target 8)
if command -v "$javac_cmd" >/dev/null; then
    javac_runner=("$javac_cmd")
else
    javac_runner=("$java_cmd" com.sun.tools.javac.Main)
fi
w=$(mktemp -d)
trap 'rm -rf "$w"' EXIT
"$node_cmd" "$d/fixture.js" "$w/fixture.gba"
# Only this original fixture's guest-installed IRQ handler requires a vector seed.
printf '%s\n' '{"seeds":[{"addr":"0x08000180","thumb":false}],"relocations":[]}' >"$w/profile.json"
"$node_cmd" "$root/tools/recompiler.js" "$w/fixture.gba" 80 --java-dir "$w/gen" --no-cartridge --profile "$w/profile.json"
rm "$w/fixture.gba"
cp -r "$w/gen" "$w/base"
"$node_cmd" "$d/weave.js" "$w/base" --baseline
sources=("$root/java/src/com/gba2apk/game/"*.java "$d/ScopedPrototype.java" "$d/ScopedProbe.java")
build() { "${javac_runner[@]}" "${javac_flags[@]}" -d "$1" "$2/"*.java "${sources[@]}"; }
build "$w/base-classes" "$w/base"
"$java_cmd" -cp "$w/base-classes" com.gba2apk.game.ScopedProbe baseline >"$w/base.log"
"$node_cmd" "$d/weave.js" "$w/gen"
build "$w/classes" "$w/gen"
"$java_cmd" -cp "$w/classes" com.gba2apk.game.ScopedProbe | tee "$w/scope.log"
diff -u "$w/base.log" <(grep '^CYCLES ' "$w/scope.log")
echo "PASS guarded and unmodified positive baseline agree at all modeled instruction boundaries"
