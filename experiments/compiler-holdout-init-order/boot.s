.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start: b entry
.space 0xae
.byte 0x96
.org 0xc0
entry:
ldr sp,=0x03007000
ldr r3,=run_init
mov lr,pc
bx r3
ldr r3,=0x02000100
mov r2,#0x61
str r2,[r3,#12]
1: b 1b
.ltorg
.section .note.GNU-stack,"",%progbits
