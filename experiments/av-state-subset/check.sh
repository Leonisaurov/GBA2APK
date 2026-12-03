#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(cd "$here/../.." && pwd)"
d="$(mktemp -d)"; trap 'rm -rf -- "$d"' EXIT
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j=${JAVA_HOME:+$JAVA_HOME/bin/}
mkdir -p "$d/java" "$d/private"
cp -R "$root/java/src" "$d/java/"
(cd "$d";git apply --check --whitespace=error "$here/staged-game.patch";git apply --whitespace=error "$here/staged-game.patch")
"${a}as" "$here/fixture.s" -o "$d/fixture.o"
"${a}ld" -T "$here/fixture.ld" "$d/fixture.o" -o "$d/fixture.elf"
"${a}objcopy" -O binary "$d/fixture.elf" "$d/fixture.gba"
h="$(sha256sum "$d/fixture.gba"|cut -d' ' -f1)"
timeout 15 node "$root/tools/recompiler.js" "$d/fixture.gba" 128 --profile "$root/tools/profile-empty.json" --no-cartridge --java-dir "$d/gen"
# Bind deterministic sorted source hashes without temporary file path names.
build="$({ for f in "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java "$here/SubsetState.java"; do
 printf '%s:' "$(basename "$f")"; sha256sum "$f"|cut -d' ' -f1
done; } | sha256sum |cut -d' ' -f1)"
loop="$("${a}nm" "$d/fixture.elf" | awk '$3=="visual_loop"{print $1}')"
test -n "$loop"
printf 'package com.gba2apk.game; final class SubsetFixture {static final String ROM="%s",BUILD="%s"; static final int LOOP=0x%s;}\n' "$h" "$build" "$loop" > "$d/gen/SubsetFixture.java"
rm "$d/fixture.gba"
timeout 25 "${j}javac" --release 8 -d "$d/classes" "$d/gen/"*.java "$d/java/src/com/gba2apk/game/"*.java \
 "$root/java/state/com/gba2apk/game/InstantSlots.java" "$here/SubsetState.java" "$here/SubsetProbe.java"
timeout 10 "${j}java" -cp "$d/classes" com.gba2apk.game.SubsetProbe "$d/private"
