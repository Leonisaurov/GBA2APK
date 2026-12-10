from pathlib import Path
import hashlib, subprocess, sys
import numpy as np
root,here,directory,core=map(Path,sys.argv[1:5]); jdk=sys.argv[5]
assert hashlib.sha256(core.read_bytes()).hexdigest()=="1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f"
sys.path.insert(0,str(root/"tools/tests"))
from compare_psg_mgba import native
fixture=(root/"tools/tests/dual-fifo-dac-fixture.js").read_text().replace("0x330e","0x120e").replace("0x730e","0x520e")
def peak(a, hz):
    sp=np.abs(np.fft.rfft((a-a.mean())*np.hanning(len(a)),32768))
    return hz-4+int(np.argmax(sp[hz-4:hz+5]))
def event(a,start, old, new):
    # An in-band change marker is at the crossing of old/new local tone power;
    # scan at single frame resolution and require previous state then sustained new state.
    n=np.arange(256); win=np.hanning(256)
    bases=[win*np.exp(-2j*np.pi*n*hz/32768) for hz in [old,new]]
    rows=[]
    for center in range(start,start+1500):
        frame=a[center-128:center+128]
        rows.append(abs(frame@bases[1])>abs(frame@bases[0]))
    for i in range(25,len(rows)-25):
        if not any(rows[i-25:i]) and all(rows[i:i+25]): return start+i
    raise AssertionError("phase transition not detected")
src=[f for f in (root/"java/src/com/gba2apk/game").glob("*.java") if f.name!="Game.java"]
result={}
for bias,mode in ((0x200,0),(0x3f0,0),(0x3f0,3)):
    token=f"{bias:x}-{mode}"
    rom=directory/(token+".gba")
    source=fixture.replace("store(0x04000084,0x80);","store(0x04000084,0x80);store(0x04000088,"+str(bias|(mode<<14))+");")
    subprocess.run(["node","-",str(rom)],input=source,text=True,check=True)
    reference,rate=native(core,rom,stereo=True);assert rate==32768
    ref=np.asarray(reference,dtype=np.float64).mean(1)
    program,classes=(directory/(token+s) for s in ("-program","-classes"))
    subprocess.run(["node",str(root/"tools/recompiler.js"),str(rom),"150","--java-dir",str(program),"--profile",str(root/"tools/profile-empty.json"),"--no-cartridge"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
    rom.unlink()
    subprocess.run([jdk+"javac","-source","8","-target","8","-Xlint:-options","-d",str(classes),str(directory/"Game.java"),str(here/"Probe.java"),*map(str,program.glob("*.java")),*map(str,src)],check=True)
    pcm=directory/"jvm.pcm"
    subprocess.run([jdk+"java","-cp",str(classes),"com.gba2apk.game.Probe",str(pcm)],check=True)
    j=np.fromfile(pcm,dtype="<i2").astype(np.float64);pcm.unlink()
    events=[]; peaks=[]
    for engine,data in (("mGBA",ref),("JVM",j)):
        e=(event(data,2500,1024,256),event(data,6000,256,1024))
        p=tuple(peak(data[s:t], hz) for s,t,hz in ((1100,2700,512),(1100,2700,1024),(4500,6100,512),(4500,6100,256)))
        level=tuple(round(np.std(data[s:t]),1) for s,t in ((1100,2700),(4500,6100)))
        print(token,engine,"peaksHz",p,"eventSamples",e,"rmsAC",level)
        if p!=(512,1024,512,256): raise AssertionError(p)
        events.append(e);peaks.append(level)
    result[bias,mode]=events,peaks
print("PASS spectral peak IDs; timestamp offsets and gain differences are informative, not silently normalized away")
# Calibrate exactly once on the neutral beginning; never fit clipped data.
baseline=result[0x200,0][1]
scale=baseline[0][0]/baseline[1][0]
def relative_errors(bias,mode):
    ref,jvm=result[bias,mode][1]
    return tuple(100*(scale*y/x-1) for x,y in zip(ref,jvm))
e0=relative_errors(0x3f0,0)
e3=relative_errors(0x3f0,3)
assert max(map(abs,e0))<5
assert all(e<-15 for e in e3), "static mode3 experiment did not discriminate"
for events,_ in result.values():
    ref,jvm=events
    assert all(x-y>250 for x,y in zip(jvm,ref)), "absolute phase mismatch was not detected"
    assert abs((jvm[1]-jvm[0])-(ref[1]-ref[0]))<=10
print("PASS relative event interval <=10 samples, neutral fit only, mode0 RMS <5%; mode3 speculative quantizer rejected")
