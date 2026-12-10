import sys
from pathlib import Path
out,labels,marks=sys.argv[1:]
U32=0xffffffff
U64=(1<<64)-1
ROOT=0xdf
start=0xd3a62519
end=0x74bc0f2e
data=[
    (1,1,0xffffffff,0xffffffff),
    (1,0x80000000,0x80000000,0xffffffff),
    (0xffffffff,0xffffffff,1,0xffffffff),
    (0x80000000,0xffffffff,0xffffffff,0x80000000),
    (0x80000000,0x80000000,0x34,0x7fffffff),
    (0,0x12345678,0,0),
]
S=['.syntax unified','.cpu arm7tdmi','.arm','.global _start',
   '_start: b setup','.org 0xb2','.byte 0x96','.org 0x200','setup:',
   'msr cpsr_c,#0xdf','ldr r7,=0x02003000',f'ldr r4,={start:#x}','str r4,[r7],#4']
cases=[]
def signed(v):
    return v if v<2**31 else v-2**32
for op in ('umull','smull','umlal','smlal'):
    for rhs in (1,2,3): # Only Rs may alias RdLo or RdHi on ARM7TDMI.
        for vector,(a,b,lo,hi) in enumerate(data):
            for shape in ('plain','flags','pred-off','pred-on'):
                i=len(cases)
                if i and i%8==0:S.extend((f'b .Lpool{i}','.ltorg',f'.Lpool{i}:'))
                status=((vector&3)<<28) | (0x40000000 if shape=='pred-on' else 0)
                tail={'plain':'','flags':'s','pred-off':'seq','pred-on':'seq'}[shape]
                for r,val in enumerate((a,b,lo,hi,status)):S.append(f'ldr r{r},={val:#x}')
                S.extend(('msr cpsr_f,r4',f'{op}{tail} r2,r3,r0,r{rhs}','mrs r5,cpsr',
                          'str r2,[r7],#4','str r3,[r7],#4','str r5,[r7],#4',
                          'str r0,[r7],#4','str r1,[r7],#4'))
                execute=shape!='pred-off'
                setflags=execute and shape!='plain'
                multiplier=(a,b,lo,hi)[rhs]
                if execute:
                    product=(signed(a)*signed(multiplier)) if op[0]=='s' else a*multiplier
                    accumulator=(hi<<32)|lo if op.endswith('al') else 0
                    v=(product+accumulator)&U64
                    lo,hi=v&U32,v>>32
                    if setflags:
                        status=(0x80000000 if v>>63 else 0)|(0x40000000 if not v else 0)
                mask=0xcfffffff if setflags else U32
                cases.append((f'{op}:{shape}:Rs{rhs}:{a:08x}:{multiplier:08x}',mask,lo,hi,status|ROOT,a,b))
S.extend((f'ldr r4,={end:#x}','str r4,[r7]','mov r4,#0','done:b done','.ltorg','.org 0x40004'))
Path(out).write_text('\n'.join(S)+'\n')
Path(labels).write_text('\n'.join(f'{r[0]} '+ ' '.join(f'{v:08x}' for v in r[1:]) for r in cases)+'\n')
Path(marks).write_text(f'{start:08x} {end:08x} {5*len(cases)}\n')
