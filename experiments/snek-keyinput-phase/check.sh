#!/usr/bin/env bash
set -Eeuo pipefail
self=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
[[ $# == 5 ]] || { echo "$0 JAVA CLASSES_AND_RESOURCES_CLASSPATH MGBA_LIBRETRO AUTHOR_ROM SCRATCH_DIRECTORY" >&2; exit 2; }
j=$1; cp=$2; core=$(realpath "$3"); rom=$4
d=$(mktemp -d "$5/snek-keyinput-phase.XXXXXX"); trap 'rm -rf "$d"' EXIT
printf '%s  %s\n' 953620b49cda0fd894922574128e930efc2c86234850d0e5ef0e714a186b6140 "$rom" | sha256sum -c -
"${CC:-cc}" -O2 -shared -fPIC -o "$d/hook.so" "$self/hook.c" -ldl
python3 - "$self/../snek-simultaneous-directions/oracle.py" "$d/ref.py" <<'PY'
import pathlib,sys
s=pathlib.Path(sys.argv[1]).read_text()
marker='        core.retro_run()'
assert s.count(marker)==1
s=s.replace(marker,'        c.CDLL(None).set_frame(frame+1)\n'+marker).replace('args.frames <= 268','args.frames <= 360')
pathlib.Path(sys.argv[2]).write_text(s)
PY
for mode in neutral diagonal; do
  mask=60; jf=260; mf=268; keys='120:8,130:0,201:60,250:0'
  if [[ "$mode" == neutral ]]; then mask=0; jf=351; mf=359; keys='120:8,130:0'; fi
  GBA2APK_REQUIRE_DETACHED=1 timeout 20s "$j" -Xmx320m -XX:ActiveProcessorCount=1 -cp "$cp" \
    -m jdk.compiler/com.sun.tools.javac.launcher.Main "$self/Probe.java" "$mask" 250 "$jf" >"$d/j.$mode" 2>"$d/j.$mode.keys"
  CORE="$core" timeout 20s env LD_PRELOAD="$d/hook.so" python3 "$d/ref.py" "$core" "$rom" --frames "$mf" --keys "$keys" >"$d/m.$mode" 2>"$d/m.$mode.keys"
done
python3 "$self/verify.py" "$d"
