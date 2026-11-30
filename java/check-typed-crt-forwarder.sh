#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/copied-interworking-proof.js"
node "$root/tools/tests/copied-interworking-boot.js" "$d/input.gba"
node "$root/tools/recompiler.js" "$d/input.gba" 120 --java-dir "$d/gen" \
    --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/report.json"
grep -hF 'requireTypedCrtCode' "$d"/gen/JavaBlock*.java
if grep -Eiq '4778|e7fd|e59fc000|e12fff1c' "$d/gen/NativeCrtData.java";then
    echo "El instalador conservó opcodes" >&2;exit 1
fi
"${j}javac" --release 8 -d "$d/classes" "$d"/gen/*.java "$root"/java/src/com/gba2apk/game/*.java \
    "$root/java/tests/TypedCrtForwarderProbe.java"
rm "$d/input.gba"
"${j}java" -cp "$d/classes" com.gba2apk.game.TypedCrtForwarderProbe
