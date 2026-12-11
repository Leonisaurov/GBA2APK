.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start: b body
.space 0xae
.byte 0x96
.org 0xc0
body:
mov r0,#0x04000000
add r0,r0,#0x100
mov r4,#0x02000000
add r4,r4,#0x300
mov r6,#1
.if OVERFLOW
mov r1,#0x00c00000
orr r1,r1,#0xff00
orr r1,r1,#0xf0
.else
mov r1,#0x00800000
.endif
mov r7,#0x04000000
add r7,r7,#0x200
mov r5,#0
.if T32
ldr r3,entry
bx r3
entry: .word kernel+1
.thumb
.endif
kernel:
str r1,[r0]
.rept 24
nop
.endr
.if SPLIT
b 1f
.else
nop
.endif
1:
ldrh r2,[r0]
strh r2,[r4,#4]
ldrh r2,[r7,#2]
strh r2,[r4,#10]
.rept 24
nop
.endr
strh r5,[r0,#2]
ldrh r2,[r0]
strh r2,[r4,#6]
ldrh r2,[r7,#2]
strh r2,[r4,#12]
.if T32
movs r2,#8
.else
mov r2,#8
.endif
strh r2,[r7,#2]
.if SPLIT
b 2f
.else
nop
.endif
2:
.rept 24
nop
.endr
ldrh r2,[r0]
strh r2,[r4,#8]
ldrh r2,[r7,#2]
strh r2,[r4,#14]
str r6,[r4]
stop: b stop
.section .note.GNU-stack,"",%progbits
