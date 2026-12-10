.syntax unified
.arm
.section .text
b entry
.org 0xb2
.byte 0x96
.org 0xc0
entry:
ldr r0,=0x04000000
ldr r1,=0x05000200
ldr r2,=0x06010000
ldr r3,=0x07000000
mov r4,#0x80
strh r4,[r0]
mov r4,#1
palette:
mov r5,r4,lsl #5
add r6,r1,r4,lsl #1
strh r5,[r6]
add r4,r4,#1
cmp r4,#16
bne palette
mov r4,#0
tiles:
and r5,r4,#7
bic r6,r4,#7
mov r6,r6,lsl #4
add r6,r6,r5,lsl #2
and r5,r4,#15
cmp r5,#15
subeq r5,r5,#1
add r5,r5,#1
orr r5,r5,r5,lsl #4
orr r5,r5,r5,lsl #8
orr r5,r5,r5,lsl #16
str r5,[r2,r6]
add r4,r4,#1
cmp r4,#32
bne tiles
mov r6,#1024
mov r4,#0x200
hide:
sub r6,r6,#8
strh r4,[r3,r6]
cmp r6,#0
bne hide
.if ENABLE
mov r4,#0x1000
.else
mov r4,#0
.endif
strh r4,[r3]
ldr r4,=0x8020
strh r4,[r3,#2]
.if CHANGE
mov r4,#0x7000
.else
mov r4,#0x1000
.endif
strh r4,[r0,#0x4c]
ldr r4,=0x1040
strh r4,[r0]
wait_visible:
ldrh r5,[r0,#6]
cmp r5,#120
bne wait_visible
wait_warmup:
ldrh r5,[r0,#6]
cmp r5,#160
bne wait_warmup
wait_y3:
ldrh r5,[r0,#6]
cmp r5,#3
bne wait_y3
wait_h0:
ldrh r5,[r0,#4]
tst r5,#2
beq wait_h0
mov r5,#0x1000
strh r5,[r0,#0x4c]
end: b end
.pool
.org 2048
