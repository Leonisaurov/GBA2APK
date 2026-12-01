#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
node "$root/tools/tests/irq-registrations.js"
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/irq-bootstrap-fixture.js" "$d"
for f in "$d"/*.gba;do
  dir="${f%.gba}"
  node "$root/tools/recompiler.js" "$f" 180 --java-dir "$dir" --profile "$root/tools/profile-empty.json" \
    --no-cartridge --irq-bootstrap --audit "$dir.audit.json"
  "${j}javac" --release 8 -d "$dir/classes" "$dir"/*.java \
    "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/IrqBootstrapProbe.java"
  read -ra e < "$dir.expect"
  "${j}java" -cp "$dir/classes" com.gba2apk.game.IrqBootstrapProbe "${e[@]}"
done
