from pathlib import Path
import sys
d=Path(sys.argv[1])
cases={
 "100":(16,0,0x200,True),"010":(0,16,0x400,True),"110":(0,16,0x400,True),"111":(16,0,0x200,True),
 "1":(0,0,0,False),"4":(0,16,0x400,True),"5":(0,16,0x400,True),"6":(0,16,0x400,True),
 "early":(0,0,0,False),"first":(16,0,0,False),"next":(16,0,0,True),"second":(32,0,0,True)}
for name,want in cases.items():
 start,clock,mark,peak,c1,c2,irq=(d/(name+".ref")).read_text().split()
 cur=lambda x,base: 0 if not int(x,16) else int(x,16)-base
 assert (cur(c1,0x03001000),cur(c2,0x03001200),int(irq,16),int(peak)>0)==want,name
 a,b,n,m,flags,p=(d/(name+".candidate")).read_text().split()
 assert (int(a),int(b),int(flags,16),int(p)>0)==want,name
 assert (4*int(n),4*int(m))==(int(a),int(b)),name
for name in ("100","010","111","early","first","next","second"):
 assert (d/(name+".default")).read_bytes()==(d/(name+".candidate")).read_bytes(),name
 previously=(d/(name+".default")).read_text()
for name in ("2","3"):
 assert (d/(name+".candidate")).read_text()=="REJECT\n"
assert (d/"110.default").read_text().startswith("16 0 4 0 0200")
print("PASS scoped late DMA binding; sticky disable, re-enable, resets, default and existing deadlines; live/cross reject")
