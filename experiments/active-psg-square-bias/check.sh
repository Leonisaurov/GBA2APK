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
    private transient boolean experimentalSquareBias;
    void enableExperimentalFixedPcm(boolean project){
        synchronized(audio){
            if(cycle!=0||serial!=0||blocks!=0||psgStream||pcmHead!=pcmTail)
                throw new IllegalStateException("PCM fixed clock requires cold start");
            experimentalSquareBias=project;
            psgStream=true;
        }
    }
"""
mix="            int lr=raw16(io,0x80),ctrl=raw16(io,0x82),mix=0;"
fork=mix+"""
            // TEST only: single active square1 oscillator, biased DAC, and 32 kHz PWM.
            int bctrl=raw16(io,0x88),bias=bctrl&0x3fe;
            if(experimentalSquareBias&&bctrl<0x4000&&bias!=0x200&&
                    !squareOn[0]&&squareOn[1]&&!waveOn&&!noiseOn){
                int left=0,right=0;
                for(int ch=0;ch<2;ch++){
                    int route=ctrl>>>(8+4*ch)&3,v=scaleDirectSound(heldPcm[ch],ctrl,ch);
                    if((route&1)!=0)right+=v;
                    if((route&2)!=0)left+=v;
                }
                int ratio=ctrl&3,duty=raw16(io,SQUARE_PARAMS[1])>>>6&3;
                int factor=squareVolume[1]*(ratio==3?0:1<<ratio)*16;
                if(((SQUARE_DUTY[duty]>>>squarePhase[1])&1)==0)factor=-factor;
                if((lr&0x200)!=0)right+=factor*((lr&7)+1);
                if((lr&0x2000)!=0)left+=factor*(((lr>>>4)&7)+1);
                int low=-bias*32,high=(0x3ff-bias)*32;
                enqueueAudio((Math.max(low,Math.min(high,left))+Math.max(low,Math.min(high,right)))/2);
                continue;
            }"""
assert original.count(mix)==1
pathlib.Path(sys.argv[2]).write_text(original.replace(needle,method+needle).replace(mix,fork))
PY
python3 -B "$here/experiment.py" "$root" "$here" "$d" "$2" "${JAVA_HOME:+$JAVA_HOME/bin/}"
