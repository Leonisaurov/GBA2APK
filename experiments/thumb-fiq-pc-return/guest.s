.syntax unified
.cpu arm7tdmi
.arm
.global _start, thumb_resume, back_in_arm
.ifndef variant
.equ variant,0
.endif
_start: b init
.org 0xb2
.byte 0x96
.org 0x200
init:
 msr cpsr_c,#0xdf
 ldr sp,=0x03007400
 mov r8,#0x81
 mov r9,#0x92
 mov lr,#0x2b
 msr cpsr_c,#0xd1
 ldr sp,=0x03007200
 mov r8,#0x18
 mov r9,#0x29
 ldr r2,=0xa00000ff
 msr spsr_cxsf,r2
 ldr r2,=thumb_resume+1
 bic lr,r2,#1
 .if variant
 movs pc,lr
 .else
 add lr,lr,#4
 subs pc,lr,#4
 .endif
.align 2
.thumb
thumb_resume:
 bpl badflags
 bcc badflags
 movs r3,#0xa7
 b capture
badflags:
 movs r3,#0xff
capture:
 ldr r0,=0x02003040
 mov r1,r8
 mov r2,r9
 stmia r0!,{r1-r3}
 mov r1,sp
 mov r2,lr
 stmia r0!,{r1,r2}
 ldr r3,=back_in_arm
 bx r3
.align 2
.ltorg
.arm
.align 2
back_in_arm:
 msr cpsr_c,#0xd1
 ldr r0,=0x02003000
 ldr r1,=0x93b76fa2
 str r1,[r0],#4
 mov r1,r8
 mov r2,r9
 mov r3,sp
 mov r4,lr
 mrs r5,spsr
 stmia r0!,{r1-r5}
 ldr r1,=0x02003040
 ldmia r1,{r2-r6}
 stmia r0!,{r2-r6}
 mrs r2,cpsr
 and r2,r2,#0x3f
 str r2,[r0],#4
 mov r2,#0
 str r2,[r0],#4
 ldr r2,=0x45cb2d8e
 str r2,[r0]
halt:b halt
.ltorg
.org 0x450
