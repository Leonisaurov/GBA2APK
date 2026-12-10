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
ldr r3,=0x07000000
mov r4,#0x80
strh r4,[r0]
mov r4,#0x800
strh r4,[r0,#8]
mov r4,#0x3c0
strh r4,[r1]
mov r4,#24
strh r4,[r1,#2]
ldr r4,=0x05000202
mov r5,#0x3c0
strh r5,[r4]
ldr r5,=0x11111111
mov r6,#0
fill0:
str r5,[r2,r6]
add r6,r6,#4
cmp r6,#32
bne fill0
ldr r2,=0x06010000
ldr r5,=0x11111111
mov r6,#0
fill1:
str r5,[r2,r6]
add r6,r6,#4
cmp r6,#32
bne fill1
mov r6,#1024
mov r5,#0x200
oam:
sub r6,r6,#8
strh r5,[r3,r6]
cmp r6,#0
bne oam
ldr r5,=0x0840
strh r5,[r3]
mov r5,#140
strh r5,[r3,#2]
ldr r5,=0x0870
strh r5,[r3,#8]
mov r5,#140
strh r5,[r3,#10]
ldr r5,=0x1050
strh r5,[r0,#0x40]
ldr r5,=0x4080
strh r5,[r0,#0x42]
mov r5,#160
strh r5,[r0,#0x44]
strh r5,[r0,#0x46]
ldr r5,=0x2100
strh r5,[r0,#0x48]
mov r5,#0x81
strh r5,[r0,#0x50]
mov r5,#8
strh r5,[r0,#0x54]
mov r5,#1
strh r5,[r0,#0x4a]
mov r5,#0xf100
strh r5,[r0]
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
mov r5,#1
strh r5,[r0,#0x48]
wait_y100:
ldrh r5,[r0,#6]
cmp r5,#100
bne wait_y100
wait_h1:
ldrh r5,[r0,#4]
tst r5,#2
beq wait_h1
mov r5,#0x100
strh r5,[r0,#0x4a]
end: b end
.pool
.org 2048
