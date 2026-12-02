/* Synthetic tail of a standard CRT table copier; installed Thumb callee is
   entered only from a hardware-raised VBlank IRQ during this test. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start:
.org 0x1400
start:
    ldr r7,=0x02000400
    ldr r0,=0x04000200
    mov r1,#1
    strh r1,[r0,#2]
    strh r1,[r0]
    ldr r2,=0x04000004
    mov r3,#8
    strh r3,[r2]
    ldr r2,=0x03007ffc
    ldr r3,=irq_handler
    str r3,[r2]
    msr cpsr_c,#0x1f
    strh r1,[r0,#8]
wait1:
    ldr r2,[r7,#8]
    cmp r2,#1
    bne wait1
    ldr r2,=0x03000455
    mov r3,#0
    strb r3,[r2]
wait2:
    ldr r2,[r7,#8]
    cmp r2,#2
    bne wait2
    strh r3,[r0,#8]     /* IME off after two real IRQ deliveries */
.if variant != 1
    ldr r2,=0x03000454+variant
    ldrb r3,[r2]       /* deliberately unproved neighboring lane */
    str r3,[r7,#16]
.endif
    ldr r3,=0x7c592ab1
    str r3,[r7,#20]
    mov r3,#0
end: b end
.align 2
irq_handler:
    stmdb sp!,{r0-r3,r12,lr}
    ldr r0,=0x04000202
    ldrh r1,[r0]
    mov r3,#1
    strh r3,[r0]
    ldr r0,[r7,#12]
    orr r0,r0,r1
    str r0,[r7,#12]     /* latch actual pending VBlank */
    mrs r0,cpsr
    and r0,r0,#31
    str r0,[r7,#0x3c]  /* require actual IRQ mode */
    ldr r3,=0x03001001
    mov lr,pc
    bx r3
    ldr r2,[r7,#8]
    str r2,[r7,#0x44]
    str r0,[r7,r2,lsl#2]
    add r2,r2,#1
    str r2,[r7,#8]
    ldmia sp!,{r0-r3,r12,lr}
    bx lr
.ltorg
.org 0x2400
.thumb
reader:
    ldr r3,=0x03000455
    ldrb r2,[r3]
    cmp r2,#0
    beq zero
    adds r0,r2,#0
    bx lr
zero:
    movs r0,#21
    bx lr
.ltorg
.space 0x20-(.-reader)
