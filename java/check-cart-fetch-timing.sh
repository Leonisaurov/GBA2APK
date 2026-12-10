#!/usr/bin/env bash
set -Eeuo pipefail
[[ $# -le 1 ]] || { echo "Uso: $0 [mgba_libretro.so]" >&2;exit 2; }
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/cart-fetch-fixture.js" "$d"
for f in "$d"/*.gba;do
    stem="${f%.gba}"
    node "$root/tools/recompiler.js" "$f" 180 --java-dir "$stem" \
      --profile "$root/tools/profile-empty.json" --no-cartridge --cart-fetch-timing --audit "$stem.audit.json"
    node - "$stem.audit.json" <<'NODE'
const assert=require("node:assert/strict"),r=require(process.argv[2]);
assert.equal(r.findings.missingStaticEdges,0);
assert.deepEqual(r.timing,{model:"unbuffered-cart-fetch",cycleExact:false});
NODE
    "${j}javac" --release 8 -d "$stem/classes" "$stem"/*.java \
      "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/CartFetchProbe.java"
    "${j}java" -cp "$stem/classes" com.gba2apk.game.CartFetchProbe >"$stem.timer"
done
python3 -B "$root/tools/tests/compare_cart_fetch_mgba.py" "$d" "$@"
