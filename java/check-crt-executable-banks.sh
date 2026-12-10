#!/usr/bin/env bash
set -Eeuo pipefail
root=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."&&pwd)
d=$(mktemp -d);trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$root/tools/tests/crt-executable-banks.js" "$d"
for id in 0 1 2;do
    node "$root/tools/recompiler.js" "$d/crt-ram-$id.gba" 200 --java-dir "$d/g$id" --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt --audit "$d/a$id.json"
    node -e 'const a=require(process.argv[1]);if(a.coverage.typedModels.startupAndMemory.tableDrivenCodeBanks!==2)process.exit(1)' "$d/a$id.json"
    "${j}javac" --release 8 -d "$d/c$id" "$d/g$id/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/TableDrivenRamStartupProbe.java"
    rm "$d/crt-ram-$id.gba";read -r -a a < "$d/crt-ram-$id.expect"
    "${j}java" -cp "$d/c$id" com.gba2apk.game.TableDrivenRamStartupProbe "${a[@]}"
done
node "$root/tools/tests/crt-irq-root.js" "$d"
for id in 0 1 2 3 4 5;do
    node "$root/tools/recompiler.js" "$d/crt-irq-$id.gba" 200 --java-dir "$d/irq-g$id" --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    "${j}javac" --release 8 -d "$d/irq-c$id" "$d/irq-g$id/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/CrtIrqRootProbe.java"
    rm "$d/crt-irq-$id.gba";read -r -a a < "$d/crt-irq-$id.expect"
    "${j}java" -cp "$d/irq-c$id" com.gba2apk.game.CrtIrqRootProbe "${a[@]}"
done
node "$root/tools/tests/irq-dynamic-bank.js" "$d"
for id in 0 1 2 3;do
    node "$root/tools/recompiler.js" "$d/irq-dynamic-$id.gba" 400 --java-dir "$d/dyn-g$id" --profile "$root/tools/profile-empty.json" --no-cartridge --typed-crt
    "${j}javac" --release 8 -d "$d/dyn-c$id" "$d/dyn-g$id/"*.java "$root"/java/src/com/gba2apk/game/*.java "$root/java/tests/CrtRegisteredIrqProbe.java"
    rm "$d/irq-dynamic-$id.gba";read -r -a a < "$d/irq-dynamic-$id.expect"
    "${j}java" -cp "$d/dyn-c$id" com.gba2apk.game.CrtRegisteredIrqProbe "${a[@]}"
done
