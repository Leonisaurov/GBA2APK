.syntax unified
.cpu arm7tdmi
.arm
.section .text
.global _start, boot, thumb_entry, cond_pc, plain_b, paired_bl, isolated_low, paired_resume
.global thumb_bxpc, arm_return, unknown_pc, computed_pc, pc_decoy, high_at_end
_start:
 b boot
.space 0xae
.byte 0x96
.org 0xc0
boot:
 ldr r12,[pc]
 bx r12
 .word thumb_entry+1
.thumb
thumb_entry:
 cmp r0,#0
cond_pc:
 beq paired_bl
plain_b:
 b isolated_low
paired_bl:
 bl leaf
.set isolated_low, paired_bl+2
paired_resume:
 b thumb_bxpc
leaf:
 bx lr
.p2align 2
thumb_bxpc:
 bx pc
 nop
.arm
arm_return:
 ldr r12,[pc]
 bx r12
 .word chooser+1
.thumb
chooser:
 cmp r0,#0
 beq high_at_end
 cmp r0,#1
 beq computed_source
unknown_pc:
 mov pc,r1
computed_source:
 adr r2,pc_decoy
computed_pc:
 mov pc,r2
.p2align 2
pc_decoy:
 b .
high_at_end:
 .hword 0xf000
