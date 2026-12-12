"""Emit original ARM/Thumb guest instructions; no retail ROM bytes."""
import sys
thumb, layout, case = map(int, sys.argv[1:4])
sink = 0x02000400 + layout * 0x2000
pairs = [(-1,0),(0,0),(1,0),(-2-layout,0),(-2147483648,-1),
         (2147483647,3),(-7,3),(7,-3)]
a,b = pairs[case]
service = 6 if layout == 0 else 7
rows = [(service,a,b)] if service == 6 else [(service,b,a)]
if len(sys.argv)>4:
    _,a,b=rows[0];print(a,b,(service<<1)|thumb);sys.exit(0)
print(''' .syntax unified
 .cpu arm7tdmi
 .arm
 .section .boot,"ax"
 .global _start
_start: b arm_entry
 .space 0xae
 .byte 0x96''')
print(' .org',hex(0xc0+layout*0x140))
print('arm_entry:')
if thumb:
    print(' ldr r0, =thumb_entry+1\n bx r0\n .ltorg\n .thumb\n .balign 2\nthumb_entry:')
for idx,(service,a,b) in enumerate(rows):
    if idx and idx%8==0:
        print(f' b next{idx}\n .ltorg\nnext{idx}:')
    print(f' ldr r0, ={a}\n ldr r1, ={b}\n ldr r2, =0x517ab122\n ldr r3, =0x1234abcd')
    print(' swi', service if thumb else service<<16)
    print(f' ldr r4, ={sink+16*idx}')
    for reg in range(4):
        print(f' str r{reg}, [r4, #{4*reg}]')
print(f' ldr r4, ={sink+16*len(rows)}')
print(' ldr r0, =0x39872ace\n str r0, [r4]\n finished: b finished\n .ltorg')
