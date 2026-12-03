.syntax unified
.cpu arm7tdmi
.arm
.section .text
.global _start, boot, thumb_entry, cond_sibling, pair, paired_resume, leaf
_start:
 b boot
.space 0xae
.byte 0x96
.org 0xc0
boot:
.ifdef OTHER_REGISTER
 ldr r3,[pc]
 bx r3
.else
 ldr r12,[pc]
 bx r12
.endif
 .word thumb_entry+1
.thumb
thumb_entry:
 bne deep_0
.ifdef LOW
 beq pair+2
.else
 beq cond_sibling
.endif
 b pair
cond_sibling:
 b cond_sibling
pair:
 bl leaf
paired_resume:
 b .
leaf:
 b leaf
.macro link i
deep_\i:
 b deep_\i+2
.endm
.irp i,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31,32,33,34,35,36,37,38,39
 link \i
.endr
 b .
