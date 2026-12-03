#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ $# == 2 ]] || { echo "usage: $0 PATH_TO_GBA2APK PINNED_MGBA" >&2; exit 2; }
root=$(cd -- "$1" && pwd)
here=$(cd -- "$(dirname -- "$0")" && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
python3 -B - "$root/java/src/com/gba2apk/game/Game.java" "$d/Game.java" <<'PY'
import pathlib,sys
original=pathlib.Path(sys.argv[1]).read_text()
needle="    public int audioRate(){"
assert original.count(needle)==1 and "enableExperimentalFixedPcm" not in original
method="""    // Only the cold-start fixed clock is exercised by this experiment.
    void enableExperimentalFixedPcm(){
        synchronized(audio){
            if(cycle!=0||serial!=0||blocks!=0||psgStream||pcmHead!=pcmTail)
                throw new IllegalStateException("PCM fixed clock requires cold start");
            psgStream=true;
        }
    }
"""
pathlib.Path(sys.argv[2]).write_text(original.replace(needle,method+needle))
PY
python3 -B "$here/experiment.py" "$root" "$here" "$d" "$2" "${JAVA_HOME:+$JAVA_HOME/bin/}"
