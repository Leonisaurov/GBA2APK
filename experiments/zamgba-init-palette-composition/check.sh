#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${1:?pass compiler checkout}; rom=${2:?pass exact local public author ROM}
queue=${3:-"$root/experiments/zig-empty-queue-init"}
palette=${4:-"$root/experiments/obj-palette-structural"}
j=${JAVA_HOME:+$JAVA_HOME/bin/}
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
mkdir -p "$d/java"
cp -R "$root/tools" "$d/"
cp -R "$root/java/src" "$d/java/"
cp "$queue/queue-hook.js" "$palette/obj-live-hook.js" "$d/tools/"
sed 's@../../tools/arm@./arm@' "$palette/inspect.js" > "$d/tools/obj-inspect.js"
python3 "$queue/stage.py" "$d" "$root"
python3 "$here/compose.py" "$d" "$palette"
palette_digest=$(python3 - "$rom" <<'PY'
import hashlib,sys
from pathlib import Path
r=Path(sys.argv[1]).read_bytes()
if hashlib.sha256(r).hexdigest()!="f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92":
    raise SystemExit("this dedicated validation expects the exact public author image")
print(hashlib.sha256(r[0x7b74:0x7b74+512]).hexdigest())
PY
)
timeout 20 node "$d/tools/recompiler.js" "$rom" 128 --profile "$root/tools/profile-empty.json" --no-cartridge --experimental-typed-queue-init 0x0800012a --experimental-structural-obj 0x080001f0 --java-dir "$d/gen"
timeout 30 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/Witness.java"
timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.Witness "$palette_digest"
