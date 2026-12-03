.syntax unified
.cpu arm7tdmi
.arm
.global _start, arm_resume, thumb_wrapper, thumb_resume, leaf
.ifndef variant
.equ variant,0
.endif
_start: b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
 msr cpsr_c,#0xdf
 ldr sp,=0x03007600
 mov r4,#0x45
 mov r6,#0x67
 mov r7,#0x78
 ldr r2,=0x7788acdc
 str r2,[sp]
 ldr r2,=0x1abcde90
 str r2,[sp,#-20]
 adr lr,arm_resume
 ldr r3,=thumb_wrapper+1
 bx r3
arm_resume:
 ldr r0,=0x02003000
 ldr r1,=0x93b76fa2
 str r1,[r0],#4
 stmia r0!,{r4,r6,r7}
 str sp,[r0],#4
 mrs r1,cpsr
 and r1,r1,#0x3f
 str r1,[r0],#4
 ldr r1,[sp]
 str r1,[r0],#4
 ldr r1,[sp,#-20]
 str r1,[r0],#4
 ldr r1,=0x02003040
 ldmia r1,{r2-r5}
 stmia r0!,{r2-r5}
 mov r1,#0
 str r1,[r0],#4
 ldr r1,=0x45cb2d8e
 str r1,[r0]
loop:b loop
.ltorg
.thumb
.align 2
thumb_wrapper:
 push {lr}
 bl leaf
thumb_resume:
 ldr r0,=0x02003040
 movs r1,#0xa5
 str r1,[r0,#8]
 mov r1,sp
 str r1,[r0,#12]
 pop {r1}
 bx r1
.align 2
leaf:
 push {r4,r7,lr}
 ldr r0,=0x02003040
 mov r1,sp
 str r1,[r0]
 mov r1,lr
 str r1,[r0,#4]
 movs r4,#4
 movs r7,#7
 .if variant
 pop {r4,r6,pc}
 .else
 pop {r4,r7,pc}
 .endif
.align 2
.ltorg
.org 0x420
