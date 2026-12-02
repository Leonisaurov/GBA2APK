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
.if MODE==3
add r3,r0,#0x10
.else
mov r3,r0
.endif
mov r4,#0
strh r4,[r3,#0x26] @ PD=0: same source row every scanline
mov r4,#0x100
strh r4,[r3,#0x20]
ldr r4,=0xfffff000
str r4,[r3,#0x28] @ -16 in 8.8 fixed point
ldr r4,=0x01010001
mov r6,#0
fill:
str r4,[r2,r6]
add r6,r6,#4
.if MODE==4
cmp r6,#240
.else
cmp r6,#64
.endif
bne fill
.if MODE==4
mov r4,#0
.else
ldr r4,=0x1c00
.endif
.if MODE==3
strh r4,[r0,#14]
ldr r4,=0x0802
.else
strh r4,[r0,#12]
.if MODE==4
ldr r4,=0x0404
.else
ldr r4,=0x0402
.endif
.endif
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
.if MODE==4
mov r5,#0x4000
.else
ldr r5,=0x5c00
.endif
.if MODE==3
.if CONTINUOUS
ldr r5,=0x1c00
.endif
strh r5,[r0,#14]
.else
.if CONTINUOUS
ldr r5,=0x1c00
.endif
strh r5,[r0,#12]
.endif
wait_y100:
ldrh r5,[r0,#6]
cmp r5,#100
bne wait_y100
wait_h1:
ldrh r5,[r0,#4]
tst r5,#2
beq wait_h1
.if MODE==4
mov r5,#0
.else
ldr r5,=0x1c00
.endif
.if MODE==3
strh r5,[r0,#14]
.else
strh r5,[r0,#12]
.endif
end: b end
.pool
.org 2048
