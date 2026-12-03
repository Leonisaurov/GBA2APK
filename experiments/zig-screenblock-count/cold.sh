#!/usr/bin/env bash
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
root=${1:?compiler checkout}; rom=${2:?exact public local author ROM}
queue=${3:-"$root/experiments/zig-empty-queue-init"}
palette=${4:-"$root/experiments/obj-palette-structural"}
composition=${5:-"$root/experiments/zamgba-init-palette-composition"}
opt=${6:-"$root/experiments/zig-bg-options-field-grant"}
dim=${7:-"$root/experiments/zig-map-dimensions-grant"}
id=${8:-"$root/experiments/zig-tileset-identity"}
j=${JAVA_HOME:+$JAVA_HOME/bin/}
d=$(mktemp -d); trap 'rm -rf -- "$d"' EXIT
mkdir -p "$d/java"; cp -R "$root/tools" "$d/"; cp -R "$root/java/src" "$d/java/"
cp "$queue/queue-hook.js" "$palette/obj-live-hook.js" "$opt/bg-hook.js" "$dim/dimensions.js" "$id/identity.js" "$here/size-count.js" "$d/tools/"
sed 's@../../tools/arm@./arm@' "$palette/inspect.js" > "$d/tools/obj-inspect.js"
python3 "$queue/stage.py" "$d" "$root"
python3 "$composition/compose.py" "$d" "$palette"
python3 "$opt/bg-stage.py" "$d" combined
python3 "$dim/dims-stage.py" "$d"
python3 "$id/identity-stage.py" "$d"
python3 "$here/size-stage.py" "$d"
read -r palette_digest mask < <(python3 - "$rom" <<'PY'
import hashlib,sys
from pathlib import Path
r=Path(sys.argv[1]).read_bytes()
if hashlib.sha256(r).hexdigest()!="f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92":
    raise SystemExit("regression witness uses the exact public author image")
print(hashlib.sha256(r[0x7b74:0x7b74+512]).hexdigest(), int.from_bytes(r[0x1acc:0x1ace],"little"))
PY
)
timeout 20 node "$d/tools/recompiler.js" "$rom" 128 --profile "$root/tools/profile-empty.json" --no-cartridge --experimental-typed-queue-init 0x0800012a --experimental-structural-obj 0x080001f0 --experimental-bg-option-fields 0x0800020e,0x08000226,0x0800023c,0x08000252 --experimental-map-dimensions --experimental-tileset-identity --experimental-screenblock-count 0x0800151e --java-dir "$d/gen"
timeout 30 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/CountCold.java" "$composition/Witness.java"
timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.CountCold "$palette_digest" "$mask"
