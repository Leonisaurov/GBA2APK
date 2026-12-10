.syntax unified
.cpu arm7tdmi
.arm
.global _start,window
_start: b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    msr cpsr_c,#0x1f
    ldr sp,sys_sp
    ldr r0,vec
    ldr r1,cb
    str r1,[r0]
    ldr r1,tm0
    mov r2,#0
    ldr r3,result
    ldr r4,ie
    mov r5,#0
    ldr r6,signature
    str r6,[r3,#20]
    mov r6,#0
    strh r6,[r4,#8]
    strh r6,[r4]
.if use_irq
    mov r6,#8
    strh r6,[r4]
    mov r6,#1
    strh r6,[r4,#8]
.endif
    ldr r0,timer
.if !use_irq
    ldr r9,tail
.endif
    b window
window:
    str r0,[r1]
 .if use_irq
    .rept 10
    add r5,r5,#1
    .endr
 .else
    .rept 8
    add r5,r5,#1
    .endr
 .endif
.if use_irq
    str r2,[r1,#4]
    str r5,[r3]
.else
    ldrh r8,[r1]
    str r2,[r1,#4]
    add r1,r3,#0
    str r8,[r1]
.endif
 .if use_irq
    b terminal
.else
    bx r9
    .thumb
.endif
terminal:
    b terminal
.arm
.align 2
sys_sp: .word 0x03007f00
vec: .word 0x03007ffc
cb: .word handler
tail:.word terminal+1
tm0:.word 0x04000100
result:.word 0x02000600
ie:.word 0x04000200
signature:.word 0x7c592ab1
.if use_irq
timer:.word 0x00c0ffe8
.else
timer:.word 0x00800000
.endif
.org 0x500
handler:
    str r5,[r3,#4]
    str r2,[r1]
    mov r0,#8
    strh r0,[r4,#2]
    ldr r0,[r3,#8]
    add r0,r0,#1
    str r0,[r3,#8]
    bx lr
.org 0x600
