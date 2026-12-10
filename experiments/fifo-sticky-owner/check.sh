#!/usr/bin/env bash
set -euo pipefail; umask 077
r=$1; core=$2; here=$(cd "$(dirname "$0")" && pwd)
a=${ARM_NONE_EABI_PREFIX:-arm-none-eabi-}; j=${JAVA_HOME:+$JAVA_HOME/bin/}
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
python3 -B "$here/inject.py" "$r/java/src/com/gba2apk/game/Game.java" "$d/Game.java"
src=()
for f in "$r"/java/src/com/gba2apk/game/*.java; do [[ "${f##*/}" == Game.java ]] || src+=("$f"); done
for v in 100 010 110 111 1 2 3 4 5 6 early first next second; do
  if [[ ${#v} == 3 && "$v" != "nex" ]];then
    args=(--defsym horizon=1280 --defsym arm1="${v:0:1}" --defsym arm2="${v:1:1}" --defsym reverse="${v:2:1}" "$here/guest.s")
  elif [[ ${#v} == 1 ]];then
    args=(--defsym horizon=1280 --defsym arm1=1 --defsym arm2=1 --defsym reverse=0 --defsym lifecycle="$v" "$here/lifecycle.s")
  else
    case "$v" in early) h=480;; first) h=512;; next) h=1024;; second) h=1536;; esac
    args=(--defsym horizon="$h" "$r/experiments/fifo-dma-deadline/guest.s")
  fi
  "${a}as" --defsym slow_clock=0 "${args[@]}" -o "$d/probe.o"
  "${a}ld" -Ttext 0x08000000 "$d/probe.o" -o "$d/probe.elf"
  "${a}objcopy" -O binary "$d/probe.elf" "$d/probe.gba"
  printf 'mGBA %s ' "$v"; python3 -B "$here/ref.py" "$core" "$d/probe.gba" | tee "$d/$v.ref"
  node "$r/tools/recompiler.js" "$d/probe.gba" 96 --java-dir "$d/$v-gen" --profile "$r/tools/profile-empty.json" --no-cartridge --cart-fetch-timing >/dev/null 2>&1
  rm "$d/probe.gba"
  "${j}javac" -source 8 -target 8 -Xlint:-options -d "$d/$v-cls" "$d/$v-gen/"*.java "$d/Game.java" "${src[@]}" "$here/Probe.java"
  printf 'default %s ' "$v"; "${j}java" -cp "$d/$v-cls" com.gba2apk.game.Probe default | tee "$d/$v.default"
  flags=(candidate)
  [[ "$v" != 2 ]] || flags=(reject f640 040000a0)
  [[ "$v" != 3 ]] || flags=(reject 0 040000a4)
  printf 'candidate %s ' "$v"; "${j}java" -cp "$d/$v-cls" com.gba2apk.game.Probe "${flags[@]}" | tee "$d/$v.candidate"
done
python3 -B "$here/assert.py" "$d"
