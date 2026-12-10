.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
setup:
 msr cpsr_c,#0xdf
 ldr r8,=0x02002010
 ldr r7,=0x02003000
 ldr r0,=0xee245b87
 str r0,[r7],#4
 bl modes
 ldr r0,=0x62a9d71b
 str r0,[r7]
 mov r0,#0
done: b done
.macro row p,u,w,l,list,cond=14
 bl reset
 .word ((\cond<<28)|(1<<27)|(\p<<24)|(\u<<23)|(\w<<21)|(\l<<20)|(2<<16)|\list)
 bl record
.endm
.macro mode p,u
 row \p,\u,1,0,0x14
 row \p,\u,1,0,0x06
 row \p,\u,0,0,0x06
 row \p,\u,1,0,0x12
 row \p,\u,1,1,0x14
 row \p,\u,1,1,0x06
 row \p,\u,0,1,0x06
 row \p,\u,1,1,0x12
 row \p,\u,1,0,0x06,0
.endm
modes:
 mov r9,lr
 mode 0,1
 mode 1,1
 mode 0,0
 mode 1,0
 bx r9
reset:
 mov r2,r8
 ldr r1,=0xad71b364
 ldr r4,=0x35a65bf2
 ldr r0,=0x10214283
 sub r3,r8,#16
 .rept 8
 str r0,[r3],#4
 add r0,#17
 .endr
 mov r0,#0xa0000000
 msr cpsr_f,r0
 bx lr
record:
 str r2,[r7],#4
 str r1,[r7],#4
 str r4,[r7],#4
 mrs r0,cpsr
 str r0,[r7],#4
 sub r3,r8,#16
 .rept 8
 ldr r0,[r3],#4
 str r0,[r7],#4
 .endr
 bx lr
.ltorg
.org 0x40004
