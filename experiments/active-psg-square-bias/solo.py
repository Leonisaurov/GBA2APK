from pathlib import Path
import hashlib, subprocess, sys
import numpy as np
root,here,directory,core=map(Path,sys.argv[1:5]); jdk=sys.argv[5]
assert hashlib.sha256(core.read_bytes()).hexdigest()=="1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f"
sys.path.insert(0,str(root/"tools/tests"))
from compare_psg_mgba import native
src=(root/"tools/tests/dual-fifo-dac-fixture.js").read_text()
src=src.replace("0x330e","0x0002").replace("0x730e","0x0002").replace("0xf080","0xf280")
def fixture(name,text):
    rom=directory/(name+".gba")
    subprocess.run(["node","-",str(rom),"--psg"],input=text,text=True,check=True)
    return rom
out={}
for bias in (0x200,0x3f0):
    text=src.replace("store(0x04000084,0x80);","store(0x04000084,0x80);store(0x04000088,"+str(bias)+");")
    rom=fixture("mGBA",text)
    data,hz=native(core,rom,stereo=True);rom.unlink()
    stereo=np.asarray(data,dtype=np.float64)
    assert hz==32768 and np.array_equal(stereo[:,0],stereo[:,1])
    out["ref",bias]=stereo.mean(1)
rom=fixture("one-jvm-program",src)
generated,classes=directory/"program",directory/"classes"
subprocess.run(["node",str(root/"tools/recompiler.js"),str(rom),"150","--java-dir",str(generated),"--profile",str(root/"tools/profile-empty.json"),"--no-cartridge"],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,check=True)
rom.unlink()
sources=[f for f in (root/"java/src/com/gba2apk/game").glob("*.java") if f.name!="Game.java"]
subprocess.run([jdk+"javac","-source","8","-target","8","-Xlint:-options","-d",str(classes),str(directory/"Game.java"),str(here/"Probe.java"),*map(str,generated.glob("*.java")),*map(str,sources)],check=True)
for bias in (0x200,0x3f0):
    for mode in ("legacy","project"):
        pcm=directory/"jvm.pcm"
        subprocess.run([jdk+"java","-cp",str(classes),"com.gba2apk.game.Probe",str(pcm),mode,hex(bias)[2:]],check=True)
        out[mode,bias]=np.fromfile(pcm,dtype="<i2").astype(np.float64);pcm.unlink()
assert np.array_equal(out["legacy",0x200],out["project",0x200])
assert np.array_equal(out["legacy",0x200],out["legacy",0x3f0])
assert not np.array_equal(out["legacy",0x3f0],out["project",0x3f0])
# Lock a single amplitude gain from the neutral early-window AC RMS.
start,end=1100,2700
ref=out["ref",0x200];baseline=out["legacy",0x200]
gain=float(np.std(ref[start:end])/np.std(baseline[start:end]))
def signed_rms(x, sign):
    x=x-x.mean()
    return float(np.sqrt(np.mean(np.maximum(x*sign,0)**2)))
bad=[]
for s,e in ((1100,2700),(4500,6100)):
    r,b,c=[out[mode,0x3f0][s:e] for mode in ("ref","legacy","project")]
    truth=[signed_rms(r,k) for k in (1,-1)]
    prev=[abs(signed_rms(b,k)*gain-y) for k,y in zip((1,-1),truth)]
    new=[abs(signed_rms(c,k)*gain-y) for k,y in zip((1,-1),truth)]
    if any(y>x for x,y in zip(prev,new)): bad.append((s,e))
    print("solo SQ2",s,e,"signed RMS errors (+,−)",tuple(round(x,1) for x in prev),"->",tuple(round(x,1) for x in new))
assert not bad,bad
print("PASS solo SQ2 mode 0: both signed level errors improve; neutral PCM byte-identical; one JVM build")
