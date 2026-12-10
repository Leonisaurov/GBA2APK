#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ $# == 1 ]] || { echo "usage: $0 PATH_TO_GBA2APK" >&2; exit 2; }
root=$(cd -- "$1" && pwd)
here=$(cd -- "$(dirname -- "$0")" && pwd)
d=$(mktemp -d); trap 'rm -rf "$d"' EXIT
j="${JAVA_HOME:+$JAVA_HOME/bin/}"
python3 -B - "$root/java/src/com/gba2apk/game/Game.java" "$d/Game.java" <<'PY'
import pathlib,sys
original=pathlib.Path(sys.argv[1]).read_text()
needle="    public int audioRate(){"
assert original.count(needle)==1 and "enableExperimentalFixedPcm" not in original
method="""    // Experimental cold-start access to the existing PSG-enabled PCM clock.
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
node "$root/tools/tests/dual-fifo-dac-fixture.js" "$d/fixture.gba" --psg
node "$root/tools/recompiler.js" "$d/fixture.gba" 150 --java-dir "$d/program"  --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/fixture.gba"
src=()
for f in "$root"/java/src/com/gba2apk/game/*.java; do [[ "${f##*/}" == Game.java ]] || src+=("$f"); done
"${j}javac" -source 8 -target 8 -d "$d/classes" "$d/program/"*.java "$d/Game.java" "$here/FixedPcmClockProbe.java" "${src[@]}"
"${j}java" -cp "$d/classes" com.gba2apk.game.FixedPcmClockProbe
