"""Build synthetic ARM LDM/STM user-bank tests without a cross-assembler."""
import struct,sys
from pathlib import Path
out, labels, marks=map(Path,sys.argv[1:])
seed,end=0xba7e12c9,0x4a93e865
rom=bytearray(0x40004)
rom[0xb2]=0x96
struct.pack_into('<I',rom,0,0xea00007e)
pc=0x200
rows=[]
def word(x):
    global pc
    struct.pack_into('<I',rom,pc,x)
    pc+=4
def imm(x):
    for r in range(16):
        n=2*r
        y=((x<<n)|(x>>(32-n)))&0xffffffff
        if y<256:return (r<<8)|y
    raise ValueError(hex(x))
def load(r,x):
    word(0xe3a00000|(r<<12)|(x&255))
    for shift in (8,16,24):
        if chunk:=x&(255<<shift):
            word(0xe3800000|(r<<16)|(r<<12)|imm(chunk))
def mode(m):word(0xe321f000|imm(0xc0|m))
def mov(rd,rs):word(0xe1a00000|rd<<12|rs)
def write(rd,base,offset):
    word(0xe5800000|base<<16|rd<<12|offset)
def read(rd,base,offset):
    word(0xe5900000|base<<16|rd<<12|offset)
def pair(label,a,b):
    word(0xe4870004);word(0xe4871004)
    rows.append((label,a,b))
def named_regs(prefix,registers,values):
    for i,(r,value) in enumerate(zip(registers,values)):
        mov(0,r)
        word(0xe1a01006)   # capture base register r6 without relying on flags
        pair(f'{prefix}:r{r}',value,base)
mode(0x1f);load(7,0x02003000);load(4,seed);write(4,7,0);word(0xe2877004)
regs=(8,10,12,13,14)
mask=sum(1<<r for r in regs)
for m in (0x11,0x12,0x13,0x17,0x1b):
    for inc in (False,True):
        for before in (False,True):
            for displacement in (0,0x40):
                word(0xeaffffff)
                base=0x02000120+displacement
                n=len(regs)
                offsets=range(4*before,4*(n+before),4) if inc else range(-4*(n-1+before),4*(1-before),4)
                offsets=list(offsets)
                low,high=offsets[0]-4,offsets[-1]+4
                flag=(int(before)<<24)|(int(inc)<<23)
                for i, off in enumerate(range(low,high+1,4)):
                    load(0,0xdead1000+i);load(5,base+off);write(0,5,0)
                old=[0x1000ffaa+r for r in regs]
                new=[0xbcd00000+(r<<8)+m for r in regs]
                bnk=[0x2000aa00+r+m for r in regs]
                privileged={r for r in regs if r>=13 or m==0x11}
                mode(0x1f)
                for r,v in zip(regs,old):load(r,v)
                mode(m)
                for r,v in zip(regs,bnk):
                    if r in privileged:load(r,v)
                load(6,base)
                word(0xe8460000|flag|mask)  # STM addressing mode, S=1 with no writeback
                tag=f'{m:02x}:{"i" if inc else "d"}{"b" if before else "a"}:{displacement}'
                for i,off in enumerate(range(low,high+1,4)):
                    load(5,base+off);read(0,5,0);mov(1,6)
                    pair(f'{tag}:mem{i}',0xdead1000+i if off in (low,high) else old[i-1],base)
                for off,v in zip(offsets,new):
                    load(0,v);load(5,base+off);write(0,5,0)
                word(0xe8560000|flag|mask)  # LDM addressing mode, S=1; not exception return
                named_regs(f'{tag}:priv',regs,[v if r in privileged else w for r,v,w in zip(regs,bnk,new)])
                mode(0x1f)
                named_regs(f'{tag}:sys',regs,new)
load(4,end);write(4,7,0);load(4,0);word(0xeafffffe)
out.write_bytes(rom)
labels.write_text(''.join(f'{name} {a:08x} {b:08x}\n' for name,a,b in rows))
marks.write_text(f'{seed:08x} {end:08x} {2*len(rows)}\n')
