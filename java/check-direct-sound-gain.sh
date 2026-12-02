#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
repo=$(cd "$(dirname "$0")/.." && pwd)
strict=()
if [[ ${1-} = --strict || ${1-} = --strict-gain ]]; then strict=("$1"); shift; fi
if (( $# > 1 )); then echo "Usage: $0 [--strict|--strict-gain] [trusted-libretro-mgba.so]" >&2; exit 2; fi
core=()
if (( $# )); then core=("$(realpath "$1")"); test -f "${core[0]}"; fi
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
node "$repo/tools/tests/make-direct-sound-gain.js" "$work"
for rom in "$work"/*.gba; do
  name=${rom%.gba}; rate=32768; [[ ${name##*/} = slowDma ]] && rate=16384
  if ! node "$repo/tools/recompiler.js" "$rom" 180 --java-dir "$name-src" --profile "$repo/tools/profile-empty.json" --no-cartridge >"$name.log" 2>&1 ||
     ! "${j}javac" --release 8 -d "$name-classes" "$name-src/"*.java "$repo"/java/src/com/gba2apk/game/*.java "$repo/java/FifoAudioOracleProbe.java" >>"$name.log" 2>&1; then
    cat "$name.log" >&2; exit 1
  fi
  "${j}java" -cp "$name-classes" com.gba2apk.game.FifoAudioOracleProbe "$name.pcm" "$rate"
done
python3 -B "$repo/tools/tests/compare_direct_sound_gain.py" "${strict[@]}" "$work" "${core[@]}"
