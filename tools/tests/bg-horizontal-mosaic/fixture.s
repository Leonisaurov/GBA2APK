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
.if BITMAP
mov r4,#0
strh r4,[r0,#0x26] @ PD=0; use source row zero throughout
mov r4,#0x100
strh r4,[r0,#0x20]
.if MOSAIC_FLAG
mov r4,#0x40
strh r4,[r0,#0xc]
.endif
ldr r5,=0x03c0001e
ldr r7,=0x42107800
mov r6,#0
fill:
str r5,[r2,r6]
add r6,r6,#4
str r7,[r2,r6]
add r6,r6,#4
cmp r6,#480
bne fill
ldr r4,=0x0403
.else
.if AFFINE
mov r4,#0
strh r4,[r0,#0x26]
mov r4,#0x100
strh r4,[r0,#0x20]
.if MOSAIC_FLAG
ldr r4,=0x2840
.else
ldr r4,=0x2800
.endif
strh r4,[r0,#12]
.else
.if MOSAIC_FLAG
ldr r4,=0x840
.else
mov r4,#0x800
.endif
strh r4,[r0,#8]
.endif
mov r4,#0x1e
strh r4,[r1,#2]
mov r4,#0x3c0
strh r4,[r1,#4]
mov r4,#0x7800
strh r4,[r1,#6]
ldr r4,=0x4210
strh r4,[r1,#8]
.if AFFINE
ldr r5,=0x04030201
.else
ldr r5,=0x43214321
.endif
mov r6,#0
fill:
str r5,[r2,r6]
add r6,r6,#4
.if AFFINE
cmp r6,#64
bne fill
ldr r4,=0x0402
.else
cmp r6,#32
bne fill
mov r4,#0x100
.endif
.endif
@ An independent OBJ mosaic remains size 4 regardless of either BG field.
orr r4,r4,#0x1000
ldr r2,=0x06014000
ldr r5,=0x12122121
mov r6,#0
obj_tiles:
str r5,[r2,r6]
add r6,r6,#4
cmp r6,#32
bne obj_tiles
ldr r2,=0x05000202
ldr r5,=0x7bde
strh r5,[r2]
ldr r5,=0x03de
strh r5,[r2,#2]
ldr r2,=0x07000000
mov r6,#1024
mov r5,#0x200
reset_oam:
sub r6,r6,#8
strh r5,[r2,r6]
cmp r6,#0
bne reset_oam
ldr r5,=0x1040
strh r5,[r2]
mov r5,#8
strh r5,[r2,#2]
mov r5,#512
strh r5,[r2,#4]
mov r5,#0x300
strh r5,[r0,#0x4c]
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
ldr r5,=0x302 @ horizontal size 3, vertical size 1
strh r5,[r0,#0x4c]
wait_y100:
ldrh r5,[r0,#6]
cmp r5,#100
bne wait_y100
wait_h1:
ldrh r5,[r0,#4]
tst r5,#2
beq wait_h1
ldr r5,=0x304 @ horizontal size 5, still no vertical mosaic
strh r5,[r0,#0x4c]
end: b end
.pool
.org 2048
