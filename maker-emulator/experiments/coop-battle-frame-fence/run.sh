#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
out="$(mktemp -d)"
trap 'rm -rf "$out"' EXIT
python3 - "../../player/src/main/java/com/gitsnup/mgbaandroid/DirectActivity.java" ActivityFixture.in "$out/DirectActivity.java" <<'PY'
from pathlib import Path
import sys
src=Path(sys.argv[1]).read_text()
start="    private final Runnable tick=new Runnable(){\n"
stop="    @Override public void onCreate(Bundle state){"
if src.count(start)!=1 or src.count(stop)!=1:raise SystemExit("tick anchor changed")
tick=src[src.index(start):src.index(stop)]
before="            if(!active || closed || core==0)return;"
after="            if(frame==DirectLinkOwner.SOLO)frame=nativeFrame(core,keys,pixels);"
if tick.count(before)!=1 or tick.count(after)!=1:raise SystemExit("pre-native boundary changed")
# Laboratory overlay only; keep the exact ordinary tick body on this side of the fence.
tick=tick.replace(before,before+"""
            if(fence.blockFrame(SystemClock.elapsedRealtime(),pump,expected->{verifyReads++;return ownExact;})){
                queue.postDelayed(this,4);
                return;
            }""")
tick=tick.replace(after,after+"\n            fence.afterFrame();")
template=Path(sys.argv[2]).read_text()
p="    // @EXACT_TICK@"
if template.count(p)!=1:raise SystemExit("fixture changed")
Path(sys.argv[3]).write_text(template.replace(p,tick))
PY
java -m jdk.compiler/com.sun.tools.javac.Main -source 8 -target 8 -d "$out" \
  "$out/DirectActivity.java" FrameFence.java FrameFenceTest.java
java -XX:-UsePerfData -cp "$out" com.gitsnup.mgbaandroid.FrameFenceTest
