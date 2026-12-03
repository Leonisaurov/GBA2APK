.syntax unified
.cpu arm7tdmi
.arm
.global _start, t_odd_pc, t_word_pc, t_bridge_pc, a_same_pc
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
setup:
 msr cpsr_c,#0xdf
 mov r0,#0xa0000000
 msr cpsr_f,r0
 ldr r7,=0x02003000
 ldr r0,=0x93b76fa2
 str r0,[r7]
 ldr r1,=t_odd+1
 adr lr,a_resume
 bx r1
a_resume:
 mrs r0,cpsr
 str r0,[r7,#12]
 ldr r1,=t_word+1
 bxne r1
 b failed
a_explicit:
 mrs r0,cpsr
 str r0,[r7,#32]
 ldr r1,=t_word+1
 bxeq r1
 ldr r0,=0x67045219
 str r0,[r7,#36]
 ldr r1,=a_same
 bx r1
a_same:
 ldr r0,=0xdb72059c
 str r0,[r7,#40]
a_same_pc:
 mov r5,pc
 str r5,[r7,#44]
 mrs r0,cpsr
 str r0,[r7,#48]
 ldr r0,=0x45cb2d8e
 str r0,[r7,#52]
 mov r0,#0
done:b done
failed:b failed
.ltorg
.thumb
.align 2
 nop
t_odd:
 bpl t_failed
 bcc t_failed
 beq t_failed
 ldr r0,=0xe1234abc
 str r0,[r7,#4]
t_odd_pc:
 mov r5,pc
 str r5,[r7,#8]
 bx lr
.align 2
t_word:
 bpl t_failed
 bcc t_failed
 beq t_failed
 ldr r0,=0x8521ed0f
 str r0,[r7,#16]
t_word_pc:
 mov r5,pc
 str r5,[r7,#20]
 ldr r2,=t_bridge+1
 bx r2
.align 2
 nop
t_bridge:
 bpl t_failed
 bcc t_failed
 beq t_failed
 ldr r0,=0x109c4fab
 str r0,[r7,#24]
t_bridge_pc:
 mov r5,pc
 str r5,[r7,#28]
 ldr r3,=a_explicit
 bx r3
t_failed:b t_failed
.align 2
.ltorg
.org 0x40004
