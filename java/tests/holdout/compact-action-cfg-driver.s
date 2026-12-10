/* Drives the original Thumb jump table and row address arithmetic, not the
   resource helper. A harness compares its observable address and ID digest. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0x200
boot: b drive
.org 0x1200
drive:
    msr cpsr_c,#0x9f
    ldr sp,=0x03007000
    ldr r7,=0x02000400
    mov r6,#0
    mov r3,#0
    cmp r3,#0
    bne resume
next:
    str r6,[r7,#8]
    str r3,[sp,#16]
    ldr r4,=0x02001000
    mov r0,r6,lsr #2
    mov r1,#3
    and r2,r6,#3
    ldr r12,=0x700
    str r0,[r4,r12]
    add r12,r12,#4
    str r2,[r4,r12]
    sub r12,r12,#16
    str r1,[r4,r12]
    add r5,sp,#8
    adr r10,resume
    ldr r12,=0x08000333  /* fixture 0 Thumb dispatch at 0x332 */
    bx r12
resume:
    ldr r0,[r7]
    eor r0,r8,r0,ror #5
    str r0,[r7]
    ldr r0,[r7,#4]
    eor r0,r4,r0,ror #5
    str r0,[r7,#4]
    ldr r6,[r7,#8]
    add r6,r6,#1
    mov r3,#0
    cmp r6,#28
    blt next
    str r6,[r7,#8]
    ldr r0,=0x7c592ab1
    str r0,[r7,#20]
    mov r0,#0
end: b end
.ltorg
