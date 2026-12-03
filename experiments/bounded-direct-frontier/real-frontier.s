.syntax unified
.cpu arm7tdmi
.arm
.section .text
.global _start, boot, deep_entry, resume, not_a_return
_start:
 b boot
.space 0xae
.byte 0x96
.org 0xc0
boot:
 bl deep_entry
resume:
 b resume
deep_entry:
 bne deep_0
not_a_return:
 b not_a_return
.macro chain i
deep_\i:
 b deep_\i+4
.endm
.irp i,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23
 chain \i
.endr
hang:
 b hang
