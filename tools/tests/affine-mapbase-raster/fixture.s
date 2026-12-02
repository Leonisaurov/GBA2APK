.syntax unified
.arm
.section .text
b entry
.org 0xb2
.byte 0x96
.org 0xc0
entry:
ldr r0,=0x04000000
ldr r1,=0x05000000
ldr r2,=0x06000000
mov r4,#0x80
strh r4,[r0]
mov r4,#0x7800
strh r4,[r1]
mov r4,#0x1e
strh r4,[r1,#2]
mov r4,#0x3c0
strh r4,[r1,#4]
ldr r4,=0x4210
strh r4,[r1,#6]
ldr r4,=0x01000100
ldr r5,=0x02000200
ldr r7,=0x03000300
add r3,r2,#64
add r8,r2,#128
mov r6,#0
fill:
str r4,[r2,r6]
str r5,[r3,r6]
str r7,[r8,r6]
add r6,r6,#4
cmp r6,#64
bne fill
add r3,r2,#0xc800
add r8,r2,#0xd000
ldr r5,=0x01010101
ldr r7,=0x02020202
mov r6,#0
maps:
str r5,[r3,r6]
str r7,[r8,r6]
add r6,r6,#4
cmp r6,#2048
bne maps
mov r4,#0x3800
strh r4,[r0,#(8+2*BG)]
mov r4,#0x100
strh r4,[r0,#(0x20+(BG-2)*16)] @ PA coordinate step
strh r4,[r0,#(0x26+(BG-2)*16)] @ PD coordinate step
ldr r4,=(0x100<<BG)+2
strh r4,[r0]
wait_visible:
ldrh r5,[r0,#6]
cmp r5,#120
bne wait_visible
wait_warmup:
ldrh r5,[r0,#6]
cmp r5,#160
bne wait_warmup
wait_y40:
ldrh r5,[r0,#6]
cmp r5,#40
bne wait_y40
wait_h0:
ldrh r5,[r0,#4]
tst r5,#2
beq wait_h0
.if CHANGE
ldr r5,=0x3900
.else
ldr r5,=0x3801
.endif
strh r5,[r0,#(8+2*BG)]
wait_y100:
ldrh r5,[r0,#6]
cmp r5,#100
bne wait_y100
wait_h1:
ldrh r5,[r0,#4]
tst r5,#2
beq wait_h1
.if CHANGE
ldr r5,=0x3a00
.else
ldr r5,=0x3802
.endif
strh r5,[r0,#(8+2*BG)]
end: b end
.pool
.org 2048
