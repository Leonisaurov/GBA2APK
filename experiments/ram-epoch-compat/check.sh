#!/usr/bin/env bash
set -euo pipefail
[[ $# == 1 ]] || { echo 'Usage: check.sh CLANG (set ARM_NONE_EABI_PREFIX / JAVA_HOME if needed)' >&2; exit 2; }
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../.." && pwd)"
clang="$(realpath -e "$(command -v -- "$1")")"
tmp="$(mktemp -d)"; trap 'rm -rf -- "$tmp"' EXIT
stage="$tmp/stage"; mkdir -p "$stage/experiments" "$stage/java"
cp -R "$root/tools" "$stage/"
cp -R "$root/java/src" "$stage/java/"
for dir in ram-epoch-source ram-epoch-api ram-epoch-dataflow compiler-holdout-ram-epochs; do
    cp -R "$root/experiments/$dir" "$stage/experiments/"
done
api="$stage/experiments/ram-epoch-api"
(
    cd "$stage"
    git apply --whitespace=error experiments/ram-epoch-source/staged-compiler.patch
    git apply --whitespace=error "$api/compiler-api.patch"
    git apply --whitespace=error "$api/runtime.patch"
)
runtime="$stage/java/src/com/gba2apk/game"
cp "$api/EpochDescriptor.java" "$runtime/"
cp "$api/emit.js" "$stage/experiments/ram-epoch-source/emit.js"
fixtures="$stage/experiments/compiler-holdout-ram-epochs"
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j=${JAVA_HOME:+$JAVA_HOME/bin/}
for spec in first:42 second:85 arm:18; do
    name=${spec%:*}; mask=${spec#*:}; isa=thumb
    if [[ $name == arm ]]; then isa=arm; fi
    "$clang" --target=arm-none-eabi -mcpu=arm7tdmi -m"$isa" -Os -ffreestanding -fno-builtin -fno-unwind-tables \
     -DSYMBOL="code_$name" -DSECTION=\".guest_$name\" -DMASK="$mask" -c "$fixtures/own.c" -o "$tmp/$name.o"
done
"${a}as" --defsym replace_arm=1 --defsym disjoint=0 "$fixtures/startup.s" -o "$tmp/boot.o"
"${a}ld" -T "$fixtures/banks.ld" "$tmp/boot.o" "$tmp/first.o" "$tmp/second.o" "$tmp/arm.o" -o "$tmp/holdout.elf"
"${a}objcopy" -O binary "$tmp/holdout.elf" "$tmp/holdout.gba"
timeout 15 node "$stage/tools/recompiler.js" "$tmp/holdout.gba" 512 --profile "$stage/tools/profile-empty.json" --no-cartridge --experimental-exact-ram-epochs --java-dir "$tmp/gen"
node "$here/check.js" "$tmp/holdout.gba" "$tmp/gen" "$runtime" "$root/java/src/com/gba2apk/game/Game.java" "$tmp"
rm "$tmp/holdout.gba"
timeout 25 "${j}javac" --release 8 -d "$tmp/classes" "$tmp/gen/"*.java "$runtime/"*.java
echo 'PASS admitted matching source archive compiles with staged runtime'
