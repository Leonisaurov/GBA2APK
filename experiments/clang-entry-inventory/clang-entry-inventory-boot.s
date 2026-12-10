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
 mov sp,#0x03000000
 add sp,sp,#0x7000
.ifdef DYNAMIC
 ldr r3,=tail_entry-0x08000000
 orr r3,r3,#0x08000000
 mov r0,#0x03000000
 str r3,[r0]
.endif
 mov r0,#0
 mov r1,#0x02000000
 mov r2,#77
 bl entry_source
 mov r1,#0x02000000
 ldr r2,=0x1928af34
 str r2,[r1,#0x200]
hang:
 b hang
.ltorg
.ifdef DECOY
.align 2
.word tail_entry
.endif
