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
mov r4,#0x1c00
strh r4,[r0,#8]
ldr r4,=0x1d05
strh r4,[r0,#10]
mov r4,#0x1e
strh r4,[r1,#2]
mov r4,#0x3c0
strh r4,[r1,#4]
ldr r4,=0x11111111
ldr r5,=0x20202020
add r3,r2,#0x4000
mov r6,#0
tiles:
str r4,[r2,r6]
str r5,[r3,r6]
add r6,r6,#4
cmp r6,#32
bne tiles
ldr r1,=0x05000202
mov r4,#0x7800
strh r4,[r1]
add r2,r2,#0x10000
ldr r4,=0x11111111
mov r6,#0
obj:
str r4,[r2,r6]
add r6,r6,#4
cmp r6,#32
bne obj
ldr r3,=0x07000000
mov r6,#1024
mov r4,#0x200
hide:
sub r6,r6,#8
strh r4,[r3,r6]
cmp r6,#0
bne hide
mov r4,#64
strh r4,[r3]
mov r4,#8
strh r4,[r3,#2]
mov r4,#0x400
strh r4,[r3,#4]
ldr r4,=0x1300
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
ldr r5,=0x1c02
.else
mov r5,#0x1c00
.endif
strh r5,[r0,#8]
wait_y100:
ldrh r5,[r0,#6]
cmp r5,#100
bne wait_y100
wait_h1:
ldrh r5,[r0,#4]
tst r5,#2
beq wait_h1
.if CHANGE
ldr r5,=0x1c01
.else
mov r5,#0x1c00
.endif
strh r5,[r0,#8]
end: b end
.pool
.org 2048
