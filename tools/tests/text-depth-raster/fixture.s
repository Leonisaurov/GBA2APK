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
strh r4,[r1,#64]
ldr r4,=0x01000100
ldr r5,=0x20002000
mov r6,#0
fill:
str r4,[r2,r6]
add r6,r6,#4
str r5,[r2,r6]
add r6,r6,#4
cmp r6,#64
bne fill
.if VARIANT==2
ldr r4,=0x1880
.else
mov r4,#0x1800
.endif
strh r4,[r0,#(8+2*BG)]
mov r4,#(0x100<<BG)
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
.if VARIANT
ldr r5,=0x1880
.else
ldr r5,=0x1800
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
.if VARIANT==2
ldr r5,=0x1880
.else
ldr r5,=0x1800
.endif
strh r5,[r0,#(8+2*BG)]
end: b end
.pool
.org 2048
