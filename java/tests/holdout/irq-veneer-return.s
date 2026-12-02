/* Guest-driven IRQ; no host injection, forced entries, or profile. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start:
    b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    msr cpsr_c, #0x1f
    ldr r7, results
    ldr r0, vec
    ldr r1, handler
    str r1, [r0]
    ldr r0, irq_regs
    mov r1, #0
    strh r1, [r0,#8]
    mov r1, #1
    strh r1, [r0]
    ldr r0, stat
    mov r1, #8
    strh r1, [r0]
    ldr r0, irq_regs
    ldr r2, guard_word
    str r2, [r7, #0x40]
    str r2, [r7, #0x48]
wait_pending:
    ldrh r1, [r0,#2]
    tst r1, #1
    beq wait_pending
    ldr r2, [r7,#20]
    str r2, [r7]       /* callback must not have run while IME=0 */
    adr r3, main_thumb+1
    bx r3
.align 2
results:    .word 0x02000600
vec:        .word 0x03007ffc
handler:    .word irq_handler
irq_regs:   .word 0x04000200
stat:       .word 0x04000004
guard_word: .word 0x50a579ce

.org 0x300
.thumb
main_thumb:
    ldr r0, ime
    movs r1, #1
    cmp r1, #1          /* Z=C=1 */
    strh r1,[r0]        /* deliver the already-pending request */
    .ifdef hold_return
    b decision           /* intentional dispatch boundary for the saved return PC */
    .endif
decision:
    beq restored_z
    ldr r2, z_clear
    str r2, [r7,#4]
    b decision
restored_z:
    ldr r2, z_set
    str r2, [r7,#4]
    b decision
.align 2
ime:      .word 0x04000208
z_clear:  .word 0x28
z_set:    .word 0x7a

.org 0x400
.arm
irq_handler:
    mrs r3, spsr
    str r3, [r7,#8]
    ldr r0, irq_regs_late
    ldrh r1, [r0,#2]
    str r1, [r7,#12]
    mov r2, #1
    strh r2, [r0,#2]
    mov r2, #0
    strh r2, [r0,#8]
    ldrh r1, [r0,#2]
    str r1, [r7,#0x44]
    .if flip_return
    eor r3, r3, #0x40000000
    msr spsr_f, r3
    .endif
    stmdb sp!, {lr}
    adr r3, irq_callback+1
    mov lr, pc
    bx r3
arm_continuation:
    .ifdef hold_return
    /* Stay in the real IRQ until after the next frame boundary. */
    ldr r0, vcount_port
hold_irq:
    ldrh r2,[r0]
    cmp r2,#160
    bhs hold_irq
    .endif
    mov r0, #0x72
    str r0, [r7,#0x3c]
    mov r0, #0x7c000000
    orr r0, r0, #0x00590000
    orr r0, r0, #0x00002a00
    orr r0, r0, #0x000000b1
    str r0, [r7,#20]
    mov r0, #0
    ldmia sp!, {lr}
    bx lr
.align 2
irq_regs_late: .word 0x04000200
    .ifdef hold_return
vcount_port: .word 0x04000006
    .endif

.org 0x500
.thumb
irq_callback:
    movs r1,#0x39      /* deliberately changes live flags, not SPSR */
    str r1,[r7,#16]
    bx lr
.org 0x600
