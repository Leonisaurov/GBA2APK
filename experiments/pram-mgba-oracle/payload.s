.syntax unified
.cpu arm7tdmi
.arm
.section .text
@ Embedded at 08002800, initially runs before the original palette code.
@ The terminal program copies every PRAM lane into a Mode 3 raster.
ldr r0,=0x04000000
mov r1,#0x80
strh r1,[r0]
ldr r0,=0x05000000
ldr r1,=0x5249
mov r2,#0x400
1:
subs r2,r2,#2
strh r1,[r0,r2]
bne 1b
.if MIXED
@ CPU writes are intentionally mixed and unaligned. No bulk transfer
@ compiler proof may infer that these writes cross BG->OBJ or wrap.
ldr r0,=0x050001ff
ldr r1,=0x34561234
str r1,[r0]              @ aligns to 1fc: 1234/3456, never OBJ
ldr r0,=0x05000600
mov r1,#0x2b
strb r1,[r0]             @ mirrored even OBJ byte: occupies whole 2b2b
ldr r0,=0x05000a03
mov r1,#0x17
strb r1,[r0]             @ mirrored odd OBJ byte: occupies whole 1717
ldr r0,=0x050005ff
ldr r1,=0x1357
strh r1,[r0]             @ mirrored unaligned H aligns to BG last
ldr r0,=0x050003fe
ldr r1,=0x56784567
str r1,[r0]              @ aligns 3fc, never wraps to origin
ldr r0,=0x05000401
mov r1,#0x29
strb r1,[r0]             @ first physical BG entry, not OBJ last
ldr r0,=0x05000802
ldr r1,=0x7654
strh r1,[r0]             @ second physical BG entry
b render
.else
ldr r1,=BOOT
bx r1
.endif
.pool

.org 0x100
render:
ldr r0,=0x05000000
ldr r1,=0x06000000
mov r3,#16
2:
mov r2,#32
3:
ldrh r4,[r0],#2
strh r4,[r1],#2
subs r2,r2,#1
bne 3b
add r1,r1,#416          @ (240 - 32) pixels * 2
subs r3,r3,#1
bne 2b
ldr r0,=0x04000000
mov r1,#0x100
strh r1,[r0,#0x20]      @ BG2 affine identity
strh r1,[r0,#0x26]
ldr r1,=0x403           @ enable BG2, Mode 3, unblank
strh r1,[r0]
4: b 4b
.pool
