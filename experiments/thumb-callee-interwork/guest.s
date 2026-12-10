.syntax unified
.cpu arm7tdmi
.arm
.global _start, arm_return, thumb_entry, thumb_resume, inner
.ifndef omit
.equ omit,0
.endif
_start:b init
.org 0xb2
.byte 0x96
.org 0x200
init:
 msr cpsr_c,#0xdf
 ldr sp,=0x03007100
 mov r4,#0x14
 mov r5,#0x25
 mov r6,#0x36
 mov r7,#0x47
 mov r8,#0x58
 mov r9,#0x69
 mov r10,#0x7a
 mov r11,#0x8b
 adr lr,arm_return
 ldr r3,=thumb_entry+1
 bx r3
arm_return:
 ldr r0,=0x02003000
 ldr r1,=0x93b76fa2
 str r1,[r0],#4
 stmia r0!,{r4-r11}
 str sp,[r0],#4
 mrs r1,cpsr
 and r1,r1,#0x3f
 str r1,[r0],#4
 ldr r1,=0x02003040
 ldmia r1,{r2,r3}
 stmia r0!,{r2,r3}
 ldr r1,=0x45cb2d8e
 str r1,[r0]
halt:b halt
.ltorg
.thumb
.align 2
thumb_entry:
 push {lr}
 bl inner
thumb_resume:
 ldr r0,=0x02003044
 movs r1,#0xa2
 str r1,[r0]
 pop {r1}
 bx r1
.align 2
inner:
 push {r4-r7}
 mov r0,r8
 mov r1,r9
 mov r2,r10
 mov r3,r11
 push {r0-r3}
 movs r4,#1
 movs r5,#2
 movs r6,#3
 movs r7,#4
 mov r8,r4
 mov r9,r5
 mov r10,r6
 mov r11,r7
 ldr r0,=0x02003040
 movs r1,#0xb1
 str r1,[r0]
 pop {r0-r3}
 mov r8,r0
 mov r9,r1
 .if !omit
 mov r10,r2
 .endif
 mov r11,r3
 pop {r4-r7}
 bx lr
.align 2
.ltorg
.org 0x400
