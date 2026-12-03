#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
[[ $# == 5 ]] || { echo "$0 JDK_BIN FROZEN_CLASSES:RESOURCES MGBA_0_10_5_CORE AUTHOR_ROM SCRATCH_DIRECTORY" >&2; exit 2; }
j=$1; cp=$2; core=$3; rom=$4
d=$(mktemp -d "$5/c2048-noop.XXXXXX"); trap 'rm -rf "$d"' EXIT
printf '%s  %s\n' a8b7179c6ec9d43d985f845ad8b2b542563712139b313649eb66d1b7d9914730 "$rom" | sha256sum -c -
"$j/javac" --release 8 -cp "$cp" -d "$d/cls" "$self/Probe.java"
for m in noop neutral; do
  GBA2APK_REQUIRE_DETACHED=1 timeout 15s "$j/java" -Xmx320m -cp "$d/cls:$cp" com.gba2apk.game.Probe "$m" "$d" >"$d/$m.j"
  timeout 10s python3 "$self/oracle.py" "$core" "$rom" "$m" "$d" >"$d/$m.m"
done
python3 "$self/verify.py" "$d"
