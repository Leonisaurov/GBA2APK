#!/usr/bin/env bash
set -Eeuo pipefail
here="$(cd "$(dirname "$0")"&&pwd)"; root="$(cd "$here/../.."&&pwd)"
d="$(mktemp -d)";trap 'rm -rf -- "$d"' EXIT
j=${JAVA_HOME:+$JAVA_HOME/bin/}
mkdir -p "$d/java"
cp -R "$root/tools" "$d/";cp -R "$root/java/src" "$d/java/"
(cd "$d";git apply --check --whitespace=error "$here/staged.patch";git apply --whitespace=error "$here/staged.patch")
cp "$here/"{fixture.js,zig-live-hook.js} "$d/tools/"
# Reuse the original synthetic proof's decoded templates and analysis.
# Import must not enter its file-generating command-line branch.
python3 - "$root/experiments/zig-startup-long-copy/long-copy.js" "$d/tools/copy-proof.js" <<'PY'
from pathlib import Path
import sys
a=Path(sys.argv[1]).read_text()
boundary="if(process.argv[2]==='--inspect'){"
assert a.count(boundary)==1
Path(sys.argv[2]).write_text(a.split(boundary)[0]+"module.exports={proof,slices};\n")
PY
node "$d/tools/fixture.js" "$d/stub.gba"
fingerprint=$(sha256sum "$d/stub.gba" |cut -d' ' -f1)
timeout 15 node "$d/tools/recompiler.js" "$d/stub.gba" 64 --profile "$root/tools/profile-empty.json" \
    --typed-crt --no-cartridge --experimental-zig-copy "$fingerprint" --java-dir "$d/gen"
rm "$d/stub.gba"
timeout 20 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/LiveCopyProbe.java"
timeout 10 "${j}java" -Xmx256m -XX:ActiveProcessorCount=1 -cp "$d/classes" com.gba2apk.game.LiveCopyProbe
