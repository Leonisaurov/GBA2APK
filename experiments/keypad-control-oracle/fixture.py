"""Write mechanically identical ARM and Thumb guest-side observations."""
import sys

thumb, shift, held_b = map(int, sys.argv[1:4])
wait_for_key = sys.argv[4:] == ['wait-for-key']
sel, other = (2, 1) if held_b else (1, 2)
print(""".syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start: b body
.space 0xae
.byte 0x96
.org """ + hex(0xc0 + shift))
print("""body:
mov r0,#0x04000000
add r0,r0,#0x100
add r0,r0,#0x30
mov r1,#0x04000000
add r1,r1,#0x200
mov r2,#0x02000000
add r2,r2,#0x300
mov r3,#0x1000""")
if thumb:
    print("""ldr r4,target
bx r4
target: .word kernel+1
.thumb""")
print("kernel:")
if wait_for_key:
    print(f"{'movs' if thumb else 'mov'} r5,#{sel}\nwait_input: ldrh r4,[r0]\ntst r4,r5\nbne wait_input")
print("ldrh r4,[r0]\nstrh r4,[r2,#2]")
# Same mask twice; change OR/AND; unsatisfied AND then return; disarm/rearm;
# empty selections with a fresh nonmatching state; a high-bit mask control.
settings = [
    0x4000 | sel, 0x4000 | sel, 0xc000 | sel, 0xc000 | sel,
    0xc000 | sel | other, 0xc000 | sel, 0x8000 | sel, 0xc000 | sel,
    0xc000 | other, 0xc000, 0x4000, 0x7c00 | sel,
]
for i, w in enumerate(settings):
    print(f"""strh r3,[r1,#2]
ldr r4,v{i}
strh r4,[r0,#2]
ldrh r5,[r1,#2]
strh r5,[r2,#{4 + 4*i}]
ldrh r5,[r0,#2]
strh r5,[r2,#{6 + 4*i}]""")
if wait_for_key:
    # Final OR selection remains armed. Observe an independent frame's keypad poll.
    print("""strh r3,[r1,#2]
ldr r6,vcount_address
wait_active: ldrh r4,[r6]
cmp r4,#160
bhs wait_active
wait_vblank: ldrh r4,[r6]
cmp r4,#160
blo wait_vblank
ldrh r5,[r1,#2]
strh r5,[r2,#52]""")
print(("movs" if thumb else "mov") + " r4,#1\nstrh r4,[r2]\nstop: b stop\n.balign 4")
if wait_for_key:
    print("vcount_address: .word 0x04000006")
for i, w in enumerate(settings):
    print(f"v{i}: .word {w}")
print('.section .note.GNU-stack,"",%progbits')
