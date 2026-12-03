#!/usr/bin/env python3
"""Scoped pinned-mGBA active-mix comparison. No waveform output is saved."""
from pathlib import Path
from statistics import pstdev
from tempfile import TemporaryDirectory
import hashlib, subprocess, sys
root,core=map(Path,sys.argv[1:])
assert hashlib.sha256(core.read_bytes()).hexdigest()=="1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f"
sys.path.insert(0,str(root/"tools/tests"))
from compare_psg_mgba import native
template=(root/"tools/tests/dual-fifo-dac-fixture.js").read_text()
windows=(("same",1100,2700),("split",4500,6100))
out={}
with TemporaryDirectory() as temp:
    rom=Path(temp)/"original-synthetic.gba"
    for routing in ("aligned","independent"):
        for bias,mode in ((0x200,0),(0x3f0,0),(0x3f0,3)):
            src=template.replace("store(0x04000084,0x80);","store(0x04000084,0x80);store(0x04000088,"+str(bias|(mode<<14))+");")
            if routing=="independent":
                src=src.replace("0x330e","0x120e").replace("0x730e","0x520e").replace("0x2277","0x2077")
            subprocess.run(["node","-",str(rom),"--psg"],input=src,text=True,check=True)
            pcm,rate=native(core,rom,stereo=True)
            assert rate==32768 and len(pcm)>6100
            for label,start,end in windows:
                s=pcm[start:end];l,r=zip(*s)
                out[routing,bias,mode,label]=s
                assert (l==r)==(routing=="aligned")
                print(routing,label,hex(bias),"pwm",mode,"SD",round(pstdev(l),1),round(pstdev(r),1),"max",max(l),max(r))
for routing in ("aligned","independent"):
    for phase,_,_ in windows:
        n=out[routing,0x200,0,phase];h=out[routing,0x3f0,0,phase];m=out[routing,0x3f0,3,phase]
        assert n!=h
        errors=sum(a!=b for a,b in zip(h,m))
        print("mGBA",routing,phase,"changed PWM 0→3 frames",errors,"/",len(h))
print("PASS pinned mGBA stereo routing and active-mix bias response; no exact JVM PCM or device claim")
