from pathlib import Path
import hashlib, subprocess, sys
import numpy as np
root,here,directory,core=map(Path,sys.argv[1:5]); jdk=sys.argv[5]
assert hashlib.sha256(core.read_bytes()).hexdigest()=="1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f"
sys.path.insert(0,str(root/"tools/tests"))
from compare_psg_mgba import native
template=(root/"tools/tests/dual-fifo-dac-fixture.js").read_text()
# Trigger SQ2 with decreasing volume (envelope period two), not a constant tone.
template=template.replace("0xf080","0xf280")
sources=[f for f in (root/"java/src/com/gba2apk/game").glob("*.java") if f.name!="Game.java"]
rows={}; candidate={}
for route,bias in (("base",0x200),("base",0x3f0),("separated",0x200),("separated",0x3f0)):
    tag=f"{route}-{bias:x}";rom=directory/(tag+".gba")
    text=template.replace("store(0x04000084,0x80);","store(0x04000084,0x80);store(0x04000088,"+str(bias)+");")
    if route=="separated":
        text=text.replace("0x330e","0x120e").replace("0x730e","0x520e").replace("0x2277","0x2077")
    subprocess.run(["node","-",str(rom),"--psg"],input=text,text=True,check=True)
    stereo,rate=native(core,rom,stereo=True);assert rate==32768
    stereo=np.asarray(stereo,dtype=np.float64)
    ref=stereo.mean(1)
    assert np.array_equal(stereo[:,0],stereo[:,1])==(route=="base")
    program,classes=(directory/(tag+s) for s in ("-program","-classes"))
    subprocess.run(["node",str(root/"tools/recompiler.js"),str(rom),"150","--java-dir",str(program),"--profile",str(root/"tools/profile-empty.json"),"--no-cartridge"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
    rom.unlink()
    subprocess.run([jdk+"javac","-source","8","-target","8","-Xlint:-options","-d",str(classes),str(directory/"Game.java"),str(here/"Probe.java"),*map(str,program.glob("*.java")),*map(str,sources)],check=True)
    pcm=directory/"jvm.pcm";subprocess.run([jdk+"java","-cp",str(classes),"com.gba2apk.game.Probe",str(pcm),"legacy"],check=True)
    j=np.fromfile(pcm,dtype="<i2").astype(np.float64);pcm.unlink(); rows[route,bias]=ref,j
    subprocess.run([jdk+"java","-cp",str(classes),"com.gba2apk.game.Probe",str(pcm),"project"],check=True)
    k=np.fromfile(pcm,dtype="<i2").astype(np.float64);pcm.unlink();candidate[route,bias]=k
    if bias==0x200: assert np.array_equal(j,k), "neutral path changed"
    assert max(abs(j))<32767, "JVM control should not hit PCM adapter clamp"
    assert len(j)>=9800
base,jbase=rows["base",0x200]
# First phase only determines the single lag, scale and offset. No clipped or second-phase data may calibrate.
fr=slice(1100,2750)
a=base[fr]
best=None
for lag in range(220,385):
    b=jbase[fr.start+lag:fr.stop+lag]
    cc=np.corrcoef(a,b)[0,1]
    if best is None or cc>best[0]:
        gain,off=np.linalg.lstsq(np.stack([b,np.ones_like(b)],axis=1),a,rcond=None)[0]
        best=(cc,lag,gain,off)
cc,lag,gain,off=best
def spectral(a,hz):
    n=len(a);u=np.arange(n)
    return abs(np.dot((a-a.mean())*np.hanning(n),np.exp(-2j*np.pi*u*hz/32768)))
for route,bias in rows:
    ref,j=rows[route,bias]
    for name,start,end,other in [("same",1100,2700,1024),("split",4500,6100,256),("return",7600,9200,1024)]:
        r=ref[start:end];u=j[start+lag:end+lag]
        fit=u*gain+off
        err=round(100*np.sqrt(np.mean((fit-r)**2))/np.std(r),1)
        rij=round(np.std(fit)/np.std(r),3)
        amp=(round(spectral(r,440)/spectral(r,512),3),round(spectral(u,440)/spectral(u,512),3))
        print(route,hex(bias),name,"rmsRatio",rij,"nrmsePct",err,"PSG440/A512",amp)
print("neutral-only fit correlation, lag in samples, gain, offset:",[round(float(x),4) for x in best])
for route in ("base","separated"):
 n,nj=rows[route,0x200];h,hj=rows[route,0x3f0]
 assert np.array_equal(nj,hj), "expected Java active-mix bias blindness"
 assert not np.array_equal(n,h), "expected independent reference bias response"
 # Non-trivial envelope decay at 440 relative to the constant Direct Sound A tone.
 a,b=[s for s in ((1100,2700),(4500,6100))]
 for engine,d,delta in [("mGBA",n,0),("JVM",nj,lag)]:
  x,y=(d[s+delta:e+delta] for s,e in (a,b))
  ratio1=spectral(x,440)/spectral(x,512);ratio2=spectral(y,440)/spectral(y,512)
  print(route,engine,"relative PSG envelope",round(ratio1,4),"->",round(ratio2,4))
  assert ratio2<ratio1*.9
print("PASS discriminator: fixed cadence and envelope direction, but no affine repair of clipped active mix")
# Bias in the reference changes PCM for exactly the same JVM input.
# Triangle inequality: at least one bias must incur this minimum error,
# regardless of chosen constant gain or offset (or any deterministic common map).
for route in ("base","separated"):
    r0,_=rows[route,0x200]; r1,_=rows[route,0x3f0]
    window=slice(4500,6100)
    gap=np.sqrt(np.mean((r0[window]-r1[window])**2))
    lower=gap/2
    assert lower>500
    print(route,"irreducible common prediction RMSE, >= ",round(float(lower),1),"PCM units")
# A separate phase probe reports what a local shift would do; never uses it
# to re-fit the shared gain, offset, or held-out PCM comparisons above.
for name,start,end in (("same",1100,2700),("split",4500,6100),("return",7600,9200)):
    expected=base[start:end]
    local=max((float(np.corrcoef(expected,jbase[start+s:end+s])[0,1]),s) for s in range(220,385))
    print("phase",name,"local best correlation / shift",round(local[0],4),local[1],"single calibration shift",lag)

# Signed RMS observations isolate bias response without claiming DAC bit accuracy.
# No per-polarity refit, and no result is a product recommendation.
def signed_rms(a,polarity):
    signed=np.maximum(a*polarity,0)
    return float(np.sqrt(np.mean(signed**2)))
for route in ("base","separated"):
    neutral,_=rows[route,0x200];high,_=rows[route,0x3f0]
    for phase,start,end in (("same",1100,2700),("split",4500,6100)):
        a=neutral[start:end];b=high[start:end]
        signed=[(signed_rms(a,sign),signed_rms(b,sign)) for sign in (1,-1)]
        assert any(abs(x-y)>500 for x,y in signed)
        print(route,phase,"positive / negative RMS neutral→high",[(round(x,1),round(y,1)) for x,y in signed])

# Common correction criterion on phase-registered, waveform DC-centered
# positive and negative halves. Detailed NRMSE remains diagnostic.
failed=[]
for route in ("base","separated"):
 ref,legacy=rows[route,0x3f0]; projected=candidate[route,0x3f0]
 for phase,start,end in (("same",1100,2700),("split",4500,6100)):
    a=ref[start:end];b=legacy[start+lag:end+lag]*gain+off;c=projected[start+lag:end+lag]*gain+off
    a=a-a.mean();b=b-b.mean();c=c-c.mean()
    sig=lambda data,sign: np.maximum(data*sign,0)
    dist=lambda x,y: np.sqrt(np.mean((x-y)**2))
    before=tuple(float(dist(sig(a,s),sig(b,s))) for s in (1,-1))
    after=tuple(float(dist(sig(a,s),sig(c,s))) for s in (1,-1))
    better=all(y<x for x,y in zip(before,after))
    if not better: failed.append((route,phase))
    print("Projection",route,phase,"pos/neg RMSE",tuple(round(x,1) for x in before),"->",tuple(round(x,1) for x in after))
print("SCOPED OPT-IN candidate", "REJECT" if failed else "passes narrow recorded conditions", failed)
assert not failed,failed
