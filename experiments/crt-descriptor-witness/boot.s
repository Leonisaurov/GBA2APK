.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start,boot,halt
_start:
 b boot
.space 0xae
.byte 0x96
.org 0xc0
boot:
 mov sp,#0x03000000
 add sp,sp,#0x7000
 ldr r0,=rows
 bl apply
 mov r1,#0x02000000
 ldr r2,=0x1928af34
 str r2,[r1,#0x200]
halt:
 b halt
.ltorg
