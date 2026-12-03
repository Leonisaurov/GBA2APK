import struct,sys
from pathlib import Path
out,labels,marks=sys.argv[1:]
M=2**32-1
Z=0x40000000
C=0x20000000
V=0x10000000
seed=0xba7e12c9
end=0x4a93e865
sentinel=0x13579bdf
edges=[
    (0x7fffffff,0,0xa0000000,0),(0x7fffffff,0,0x90000000,32),
    (0x80000000,1,0xa0000000,32),(0x80000000,1,0x90000000,0),
    (0xffffffff,0xffffffff,0xa0000000,33),(0xffffffff,1,0x90000000,255),
    (0,0xffffffff,0xa0000000,32),(0,0xffffffff,0x90000000,33),
    (0x80000000,0xffffffff,0x70000000,1),(0x7fffffff,0x80000000,0x50000000,31),
    (0x7ffffffe,3,0x30000000,1),(0x80000001,0xfffffffe,0x10000000,2),
]
S=['.syntax unified','.cpu arm7tdmi','.arm','.global _start',
   '_start: b setup','.org 0xb2','.byte 0x96','.org 0x200','setup:',
   'msr cpsr_c,#0xdf','ldr r7,=0x02003000',f'ldr r4,={seed:#x}','str r4,[r7],#4']
results=[]
def emit(*lines):
    S.extend(lines)
def operand(b,flags,kind,amount):
    if kind=='rrx':
        return (((flags&C)!=0)<<31)|(b>>1)
    if kind=='ror':
        k=amount%32
        return ((b>>k)|(b<<(32-k)))&M
    if kind=='lsr':
        return b>>amount
    return b
def signed(n):
    return n-2**32 if n>>31 else n
def calculate(op,a,b,p):
    cin=(p&C)!=0
    if op=='adc':
        unsigned=a+b+cin
        wide=signed(a)+signed(b)+cin
        carry=unsigned> M
    else:
        unsigned=a-b-(not cin)
        wide=signed(a)-signed(b)-(not cin)
        carry=unsigned>=0
    v=unsigned&M
    flags=(v&0x80000000)|(Z if v==0 else 0)|(C if carry else 0)|(V if not -2**31<=wide<2**31 else 0)
    return v,flags
def row(op,a,b,p,amount,kind,shape):
    k=len(results)
    if k and k%8==0:
        emit(f'b .Lpool{k}', '.ltorg',f'.Lpool{k}:')
    emit(f'ldr r0,={a:#x}',f'ldr r1,={b:#x}',f'ldr r2,={sentinel:#x}',f'mov r3,#{amount}',
         f'ldr r4,={p:#x}','msr cpsr_f,r4')
    if shape=='thumb':
        emit(f'ldr r6,=thumb_{op}+1',f'adr lr,.Lback{k}','bx r6',f'.Lback{k}:','mov r2,r0')
    else:
        suffix={'plain':'','s':'s','eq_false':'seq','ne_false':'sne'}[shape]
        shift={'rrx':',rrx','ror':',ror r3','lsr':',lsr r3','none':''}[kind]
        emit(f'{op}{suffix} r2,r0,r1{shift}')
    emit('mrs r5,cpsr','str r2,[r7],#4','str r5,[r7],#4')
    if shape.endswith('false'):
        assert (p&Z != 0)==(shape=='ne_false')
        result,flags=sentinel,p
    else:
        result,flags=calculate(op,a,operand(b,p,kind,amount),p)
        if shape=='plain':
            flags=p
    results.append((f'{shape}:{op}:{kind}:{a:08x}:{b:08x}:{p:08x}:{amount}',result,flags|0xdf))
for op in ('adc','sbc'):
    for a,b,p,n in edges:
        for kind in ('rrx','ror','lsr'):
            row(op,a,b,p,n,kind,'s')
        row(op,a,b,p,n,'none','thumb')
    for a,b,p,n in edges[::3]:
        row(op,a,b,p,n,'rrx','plain')
        row(op,a,b,p&~Z,n,'rrx','eq_false')
        row(op,a,b,p|Z,n,'ror','ne_false')
emit(f'ldr r4,={end:#x}','str r4,[r7]','mov r4,#0','done:b done','.ltorg','.thumb','.align 2',
     'thumb_adc:','adcs r0,r1','bx lr','.align 2','thumb_sbc:','sbcs r0,r1','bx lr','.org 0x40004')
Path(out).write_text('\n'.join(S)+'\n')
Path(labels).write_text('\n'.join(f'{label} {a:08x} {p:08x}' for label,a,p in results)+'\n')
Path(marks).write_text(f'{seed:08x} {end:08x} {2*len(results)}\n')
