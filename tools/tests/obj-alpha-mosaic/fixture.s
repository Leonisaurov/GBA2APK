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
mov r4,#0x1e
strh r4,[r1,#2]
ldr r4,=0x05000202
mov r5,#0x3c0
strh r5,[r4]
mov r5,#0x7800
strh r5,[r4,#2]
mov r5,#0x300
strh r5,[r0,#0x4c]
@ Only backdrop and disabled BG2 are eligible blend targets; BG0 is not.
mov r5,#0x2400
strh r5,[r0,#0x50]
ldr r5,=0x0808
strh r5,[r0,#0x52]
ldr r5,=0x10101010
mov r6,#0
fill0:
str r5,[r2,r6]
add r6,r6,#4
cmp r6,#32
bne fill0
ldr r2,=0x06010000
ldr r5,=0x20100201
ldr r7,=0x21000102
mov r6,#0
fill1:
tst r6,#4
streq r5,[r2,r6]
strne r7,[r2,r6]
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
ldr r5,=0x0440
strh r5,[r3]
mov r5,#9
strh r5,[r3,#2]
ldr r5,=0x1470
strh r5,[r3,#8]
mov r5,#9
strh r5,[r3,#10]
mov r5,#0x1100
strh r5,[r0]
end: b end
.pool
.org 2048
