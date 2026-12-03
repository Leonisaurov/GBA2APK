.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start,boot
_start:
 b boot
.space 0xae
.byte 0x96
.org 0xc0
boot:
 mov sp,#0x03000000
 add sp,sp,#0x7000
 mov r0,#0
 mov r1,#2
 bl consume
 mov r2,#0x02000000
 str r0,[r2,#0x80]
 mov r0,#1
 mov r1,#2
 bl consume
 mov r2,#0x02000000
 str r0,[r2,#0x100]
 mov r0,#2
 mov r1,#2
 bl consume
 mov r2,#0x02000000
 str r0,[r2,#0x104]
 ldr r3,=0x1928af34
 str r3,[r2,#0x200]
hang:
 b hang
.ltorg
