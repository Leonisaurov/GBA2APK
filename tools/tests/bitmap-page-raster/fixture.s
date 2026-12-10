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
mov r4,#0
strh r4,[r0,#0x26]
mov r4,#0x100
strh r4,[r0,#0x20]
.if MODE==5
ldr r4,=0x001e0000
ldr r5,=0x03c00000
.else
ldr r4,=0x01010001
ldr r5,=0x02020002
.endif
add r3,r2,#0xa000
mov r6,#0
tiles:
str r4,[r2,r6]
str r5,[r3,r6]
add r6,r6,#4
.if MODE==5
cmp r6,#320
.else
cmp r6,#240
.endif
bne tiles
ldr r4,=0x0400+MODE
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
ldr r5,=0x0410+MODE
strh r5,[r0]
wait_y100:
ldrh r5,[r0,#6]
cmp r5,#100
bne wait_y100
wait_h1:
ldrh r5,[r0,#4]
tst r5,#2
beq wait_h1
ldr r5,=0x0400+MODE
strh r5,[r0]
end: b end
.pool
.org 2048
