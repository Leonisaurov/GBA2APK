"""Synthetic ARMv4T register-bank and PSR field fixture."""
import sys
from pathlib import Path
out, labels, marks = map(Path, sys.argv[1:])
seed, end = 0xba7e12c9, 0x4a93e865
rows = []
s = ['.syntax unified', '.cpu arm7tdmi', '.arm', '.global _start',
     '_start: b setup', '.org 0xb2', '.byte 0x96', '.org 0x200',
     'setup:', 'msr cpsr_c,#0xdf', 'ldr r7,=0x02003000',
     f'ldr r4,={seed:#x}', 'str r4,[r7],#4']
modes = {'sys': 0x1f, 'fiq': 0x11, 'irq': 0x12, 'svc': 0x13, 'abt': 0x17, 'und': 0x1b}
banked = {}
for idx, (name, mode) in enumerate(modes.items()):
    banked[name] = [0x02000100+idx*0x100, 0x13570000+idx]
    s += [f'msr cpsr_c,#{0xc0+mode:#x}', f'ldr sp,={banked[name][0]:#x}', f'ldr lr,={banked[name][1]:#x}']
    if name == 'sys':
        s += ['ldr r8,=0x12345008', 'ldr r12,=0x1234500c']
    if name == 'fiq':
        s += ['ldr r8,=0xabcd0008', 'ldr r12,=0xabcd000c']
    if name != 'sys':
        s += [f'ldr r6,={(idx<<28)|0x3f:#x}', 'msr spsr_fsxc,r6']

def pair(label, a, b, inst):
    rows.append((label,a,b))
    if len(rows) % 11 == 0: s.append("split")
    s.extend(inst + ['str r0,[r7],#4','str r1,[r7],#4'])

for flags in range(16):
    for idx,(name,mode) in reversed(list(enumerate(modes.items()))):
        s += [f'msr cpsr_c,#{0xc0+mode:#x}', f'mov r6,#{flags<<28:#x}', 'msr cpsr_f,r6']
        pair(f'{name}:{flags:x}:sp-lr', *banked[name], ['mov r0,sp','mov r1,lr'])
        pair(f'{name}:{flags:x}:r8-r12', *( (0xabcd0008,0xabcd000c) if name=='fiq' else (0x12345008,0x1234500c)), ['mov r0,r8','mov r1,r12'])
        if name != 'sys':
            pair(f'{name}:{flags:x}:psr', (flags<<28)|0xc0|mode,(idx<<28)|0x3f,['mrs r0,cpsr','mrs r1,spsr'])
s += [f'ldr r4,={end:#x}','str r4,[r7]','mov r4,#0','done:b done','.ltorg','.org 0x40004']
labels.write_text(''.join(f'{label} {a:08x} {b:08x}\n' for label,a,b in rows))
marks.write_text(f'{seed:08x} {end:08x} {2*len(rows)}\n')

# All emitted words are literal ARMv4T encodings rather than an assembler dependency.
import struct
rom = bytearray(0x40004)
rom[0xb2] = 0x96
struct.pack_into('<I',rom,0,0xea00007e)
regs = {'sp':13,'lr':14,**{f'r{i}':i for i in range(16)}}
pc = 0x200
def word(x):
    global pc
    struct.pack_into('<I',rom,pc,x)
    pc += 4
def imm(x):
    for r in range(16):
        bits=2*r
        y=((x<<bits)|(x>>(32-bits)))&0xffffffff
        if y<256: return (r<<8)|y
    raise ValueError(hex(x))
def load(rd,value):
    word(0xe3a00000|(rd<<12)|(value&255))
    for k in (8,16,24):
        v=value&(255<<k)
        if v: word(0xe3800000|(rd<<16)|(rd<<12)|imm(v))
for line in s[s.index('setup:')+1:]:
    op,_,arg=line.partition(' ')
    a,*b=arg.split(',')
    if op=='msr':
        if a=='cpsr_c': word(0xe321f000|imm(int(b[0][1:],0)))
        elif a=='cpsr_f': word(0xe128f000|regs[b[0]])
        elif a=='spsr_fsxc': word(0xe16ff000|regs[b[0]])
        else: raise ValueError(line)
    elif op=='ldr': load(regs[a],int(b[0][1:],0))
    elif op=='mov':
        v=b[0]
        word((0xe3a00000|imm(int(v[1:],0)) if v.startswith('#') else 0xe1a00000|regs[v])|(regs[a]<<12))
    elif op=='str':
        assert b in (['[r7]'], ['[r7]','#4'])
        word((0xe5870000 if len(b)==1 else 0xe4870004)|(regs[a]<<12))
    elif op=='mrs': word((0xe10f0000 if b[0]=='cpsr' else 0xe14f0000)|(regs[a]<<12))
    elif line=="split":
        word(0xeaffffff)  # target next word; bound static block discovery
    elif line=='done:b done': word(0xeafffffe)
    elif line not in ('.ltorg','.org 0x40004'): raise ValueError(line)
out.write_bytes(rom)
