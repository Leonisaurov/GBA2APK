#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
if command -v "${j}javac" >/dev/null;then compiler=("${j}javac" --release 8)
else compiler=("${j}java" com.sun.tools.javac.Main -source 8 -target 8);fi
node "$root/tools/tests/copied-thumb-tagged-adr.js"
node "$root/tools/tests/copied-thumb-literal-bx.js"
node "$root/tools/tests/copied-thumb-literal-thumb.js"
node "$root/tools/tests/copied-thumb-mov-literal-pc.js"
node "$root/tools/tests/copied-thumb-movpc.js"
node "$root/tools/tests/copied-thumb-noreturn-movpc.js"
node "$root/tools/tests/copied-thumb-lr-alias.js"
node "$root/tools/tests/copied-thumb-constant-add-pc.js"
node "$root/tools/tests/copied-arm-pc-relative.js"
node "$root/tools/tests/copied-arm-register-pc.js"
node "$root/tools/tests/copied-arm-bl-noreturn.js"
node "$root/tools/tests/copied-arm-literal-predicated.js"
node "$root/tools/tests/copied-arm-predicated-bx.js"
node "$root/tools/tests/copied-thumb-leaf-lr-slot.js"
node "$root/tools/tests/copied-thumb-leaf-cfg.js"
node "$root/tools/tests/copied-arm-ldm-spsr-audit.js"
node "$root/tools/tests/cpuset-bank-audit.js" "$d"
for f in "$d"/*.gba;do
  dir="${f%.gba}"
  node "$root/tools/recompiler.js" "$f" 180 --java-dir "$dir" --profile "$root/tools/profile-empty.json" \
    --no-cartridge --irq-bootstrap --audit "$dir.audit.json"
  "${compiler[@]}" -d "$dir/classes" "$dir"/*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/CpuSetBankProbe.java"
  rm "$f"
  read -r -a fixture < "$dir.expect"
  node "$root/tools/tests/check-installed-exception-report.js" "$dir.audit.json" "${fixture[@]}"
  "${j}java" -cp "$dir/classes" com.gba2apk.game.CpuSetBankProbe "${fixture[@]}"
done
