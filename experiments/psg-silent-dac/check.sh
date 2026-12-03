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
method="""    private transient boolean experimentalFixedDirectDac;
    void enableExperimentalFixedPcm(boolean directDac){
        synchronized(audio){
            if(cycle!=0||serial!=0||blocks!=0||psgStream||pcmHead!=pcmTail)
                throw new IllegalStateException("PCM fixed clock requires cold start");
            experimentalFixedDirectDac=directDac;
            psgStream=true;
        }
    }
    private int foldExperimentalDirectDac(int ctrl){
        int left=0,right=0;
        for(int ch=0;ch<2;ch++){
            int routes=ctrl>>>(8+4*ch)&3;
            int sample=scaleDirectSound(heldPcm[ch],ctrl,ch);
            if((routes&1)!=0)right+=sample;
            if((routes&2)!=0)left+=sample;
        }
        int bias=raw16(io,0x88)&0x3fe;
        int low=-bias*32,high=(0x3ff-bias)*32;
        return (Math.max(low,Math.min(high,left))+Math.max(low,Math.min(high,right)))/2;
    }
"""
old_mix="""            int lr=raw16(io,0x80),ctrl=raw16(io,0x82),mix=0;"""
new_mix=old_mix+"""
            if(experimentalFixedDirectDac&&!squareOn[0]&&!squareOn[1]&&!waveOn&&!noiseOn){
                enqueueAudio(foldExperimentalDirectDac(ctrl));
                continue;
            }"""
assert original.count(old_mix)==1
out=original.replace(needle,method+needle).replace(old_mix,new_mix)
pathlib.Path(sys.argv[2]).write_text(out)
PY
node "$root/tools/tests/dual-fifo-dac-fixture.js" "$d/fixture.gba" --psg
node "$root/tools/recompiler.js" "$d/fixture.gba" 150 --java-dir "$d/program"  --profile "$root/tools/profile-empty.json" --no-cartridge
rm "$d/fixture.gba"
src=()
for f in "$root"/java/src/com/gba2apk/game/*.java; do [[ "${f##*/}" == Game.java ]] || src+=("$f"); done
"${j}javac" -source 8 -target 8 -d "$d/classes" "$d/program/"*.java "$d/Game.java" "$here/FixedPcmClockProbe.java" "${src[@]}"
"${j}java" -cp "$d/classes" com.gba2apk.game.FixedPcmClockProbe
