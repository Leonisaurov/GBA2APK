"""Semantic verifier for the isolated public Apotris battery trace."""
from pathlib import Path
import sys

d=Path(sys.argv[1])
def battery(name):
    blob=(d/(name+".sav")).read_bytes()
    assert len(blob)==65536, f"unexpected battery size for {name}"
    return blob

played,reopened,fresh,erased=map(battery,("played","reopened","fresh","erased"))
assert played==reopened, "reopening changed the played battery"
assert fresh==erased and fresh!=played, "erased and absent controls must agree but not equal played"
assert sum(a!=b for a,b in zip(played,fresh))==22, "calibrated progression record differs"

head=b"P6\n240 160\n255\n"
def frame(mode,num):
    blob=(d/(mode+"-capture")/f"frame-{num:04d}.ppm").read_bytes()
    assert blob.startswith(head) and len(blob)==len(head)+240*160*3, (mode,num)
    return blob[len(head):]
def rgb5_difference(a,b):
    return sum(any((x>>3)!=(y>>3) for x,y in zip(a[i:i+3],b[i:i+3])) for i in range(0,len(a),3))
nums=[1,*range(20,401,20)]
assert all(frame("fresh",n)==frame("erased",n) for n in nums)
diffs={n:rgb5_difference(frame("fresh",n),frame("reopened",n)) for n in nums}
assert next(n for n,v in diffs.items() if v)==60
assert diffs[60]==448 and diffs[400]==2739
print("PASS Apotris battery: F1450→cold F400, 65536 bytes preserved; 22 differ from both controls")
print("PASS 21/21 absent/erased captures exact, played save diverges F60 (448 RGB5 pixels), F400 (2739)")
