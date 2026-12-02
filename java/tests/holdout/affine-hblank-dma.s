.syntax unified
.cpu arm7tdmi
.arm
b boot
.org 0xb2
.byte 0x96
.org 0xc0
boot:
    mov r8, #0x04000000
    mov r9, #0x03000000
    mov r10, #0x02000000
    add r10, r10, #0xb00

    mov r3, #0x100
    strh r3, [r9]
    mov r3, #0x200
    strh r3, [r9, #2]
    mov r3, #0x300
    strh r3, [r9, #4]
    mov r3, #0x400
    strh r3, [r9, #6]

    mov r0, #16
    mov r1, #count
    bl sample
    str r2, [r10]
    str r3, [r10, #4]
    ldrh r0, [r9, #0x80]
    str r0, [r10, #8]
    mov r0, #0x7c000000
    orr r0, r0, #0x00590000
    orr r0, r0, #0x2a00
    orr r0, r0, #0xb1
    str r0, [r10, #20]
    mov r0, #0
halt:
    b halt

// r0: selected visible line; r1: beat count, zero for an unarmed control.
// Publish the timer value seen by the first CPU read after HBlank and IF.
// The timer is free-running through DMA; it isn't a PPU dot counter.
sample:
line:
    ldrh r2, [r8, #6]
    cmp r2, r0
    bne line
    add r4, r8, #0x200
    mov r2, #0x100
    strh r2, [r4, #2]
    .if ram_destination
    add r5, r9, #0x80
    .else
    add r5, r8, #0x28
    .endif
    str r9, [r8, #0xb0]
    str r5, [r8, #0xb4]
    cmp r1, #0
    movne r2, #0xe0000000
    orrne r2, r2, #0x00400000
    moveq r2, #0
    orr r2, r2, r1
    str r2, [r8, #0xb8]
    mov r2, #0x00800000
    str r2, [r8, #0x100]
hblank:
    ldrh r2, [r8, #4]
    tst r2, #2
    beq hblank
    .if split_poll
    b resume
    .else
    nop
    .endif
resume:
    add r5, r8, #0x100
    ldrh r2, [r5]
    ldrh r3, [r4, #2]
    mov r0, #0
    strh r0, [r5, #2]
    bx lr
    .ltorg
