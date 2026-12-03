.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start:
 b boot
.space 0xae
.byte 0x96
.org 0xc0
boot:
 mov r1,#0x02000000
 mov r0,#2
 bl jump
 mov r1,#0x02000000
 mov r0,#3
 str r0,[r1,#16]
 mov r0,#4
 bl jump
 mov r1,#0x02000000
 mov r0,#8
 bl jump
 mov r1,#0x02000000
 ldr r2,=0x1928af34
 str r2,[r1,#0x200]
hang:
 b hang
.ltorg
