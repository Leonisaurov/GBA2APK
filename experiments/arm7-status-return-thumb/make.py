"""Independent ARM exception-return semantics with seeded SPSR and no BIOS."""
import struct,sys
from pathlib import Path
out,labels,marks=map(Path,sys.argv[1:])
seed,end=0xba7e12c9,0x4a93e865
rom=bytearray(0x40004);rom[0xb2]=0x96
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
        if fragment:=x&(255<<shift):
            word(0xe3800000|(r<<16)|(r<<12)|imm(fragment))
def mode(m):word(0xe321f000|imm(0xc0|m))
def mov(rd,rs):word(0xe1a00000|rd<<12|rs)
def write(rd,base,offset): word(0xe5800000|base<<16|rd<<12|offset)
def pair(label,a,b):
    word(0xe4870004);word(0xe4871004)
    rows.append((label,a,b))
mode(0x1f);load(7,0x02003000);load(4,seed);write(4,7,0);word(0xe2877004)
for idx,(start,to) in enumerate([(0x12,0x1f),(0x13,0x11),(0x11,0x17),(0x1b,0x13)]):
    for nzcv in (0,3,5,6,9,10,12,15):
        for multi in (False,True):
            tag=f'{start:x}:{to:x}:{nzcv:x}:{multi}'
            word(0xeaffffff)
            mode(to)
            destsp=0x02008000+idx*0x100
            destlr=0xa0123400+idx
            load(13,destsp);load(14,destlr)
            load(8,0x16000008+idx)
            mode(start)
            load(13,0x02009000+idx*0x100);load(14,0xc0123400+idx)
            if start==0x11 or to==0x11:load(8,0xb1000008+idx)
            irq=(nzcv&3)<<6
            restored=(nzcv<<28)|irq|to|0x20
            load(4,restored);word(0xe16ff004)
            load(5,0x02001100)
            load(2,0x12345000+idx)
            if multi:
                write(2,5,0)
                load(2,0x5555aaaa)
            # Static audit path: NE branch is reachable to the analyzer,
            # but dead in execution after CMP r3,r3. This gives the
            # independently known target a real block, not a profile seed.
            word(0xe1530003)
            marker=pc;word(0)
            address_instruction=pc;word(0)
            if multi:
                write(6,5,4)
                word(0xe8f58004) # LDMIA r5!,{r2,pc}^
            else:
                word(0xe1b0f006) # MOVS pc,r6
            target=pc
            # MOV r1,sp; BX pc. This first operation exists only
            # in Thumb and does not touch the just-restored flags.
            word(0x4669e000 if multi else 0x46c04669) # low halfword is poison B +4 for LDM
            word(0x46c04778)  # aligned BX pc; unexecuted halfword
            landing=target+(2 if multi else 0)
            saved_pc=landing+(nzcv&1)
            struct.pack_into('<I',rom,address_instruction,0xe28f6000|imm(saved_pc-address_instruction-8))
            word(0xe10f0000);pair(tag+':cpsr-then-sp-written-from-thumb',restored&~0x20,destsp)
            mov(0,14);mov(1,8)
            r8=0x16000008+idx
            pair(tag+':lr-r8',destlr,r8)
            if multi:
                mov(0,5);mov(1,2)
                pair(tag+':writeback-r2',0x02001108,0x12345000+idx)
            # See the target by a standard literal BX veneer on a dead
            # conditional path, without changing the runtime return mechanism.
            word(0xea000002)
            thunk=pc
            word(0xe59f6000);word(0xe12fff16);word(0x08000000|landing|1)
            struct.pack_into('<I',rom,marker,0x1a000000|((thunk-marker-8)//4&0xffffff))
mode(0x1f);load(4,end);write(4,7,0);load(4,0);word(0xeafffffe)
out.write_bytes(rom)
labels.write_text(''.join(f'{name} {a:08x} {b:08x}\n' for name,a,b in rows))
marks.write_text(f'{seed:08x} {end:08x} {2*len(rows)}\n')
