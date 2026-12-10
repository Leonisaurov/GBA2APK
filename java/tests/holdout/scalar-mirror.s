/* ARM7TDMI scalar alignment at the last byte of an extra RAM mirror. */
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
    ldr r7, report
    ldr r2, canonical_end
    ldr r1, mirror_odd
    ldr r3, original
    str r3, [r2]
    ldr r3, canary
    str r3, [r2, #-4]
    ldr r6, canonical_start
    str r3, [r6]
.if thumb_case
    adr r4, operations+1
    mov lr, pc
    bx r4
.else
    ldr r0, [r1]
    str r0, [r7]
    ldrh r0, [r1]
    str r0, [r7, #4]
    ldrsh r0, [r1]
    str r0, [r7, #8]
    ldr r0, [r2]
    str r0, [r7, #12]
    ldr r3, replacement
    str r3, [r1]
    ldr r0, [r2]
    str r0, [r7, #16]
    ldr r3, half_replacement
    strh r3, [r1]
.endif
    ldr r0, [r2]
    str r0, [r7, #0x3c]
    ldr r0, [r6]
    str r0, [r7, #0x40]
    ldr r0, [r2, #-4]
    str r0, [r7, #0x44]
    ldr r0, [r1,#-3]
    str r0, [r7, #0x48]
    mov r0, #0x7c000000
    orr r0, r0, #0x00590000
    orr r0, r0, #0x00002a00
    orr r0, r0, #0x000000b1
    str r0, [r7, #20]
    mov r0, #0
terminal:
    b terminal
.align 2
report:           .word 0x02000500
canonical_end:    .word last_word
mirror_odd:       .word mirror_end
canonical_start:  .word first_word
original:         .word 0xb3a29180
replacement:      .word 0x2468ace0
half_replacement: .word 0x000097d5
canary:           .word 0x50a579ce

.org 0x300
.thumb
operations:
    ldr r0, [r1]
    str r0, [r7]
    ldrh r0, [r1]
    str r0, [r7, #4]
    movs r4, #0
    ldrsh r0, [r1,r4]
    str r0, [r7, #8]
    ldr r0, [r2]
    str r0, [r7, #12]
    ldr r3, replacement_thumb
    str r3, [r1]
    ldr r0, [r2]
    str r0, [r7, #16]
    ldr r3, half_thumb
    strh r3, [r1]
    bx lr
.align 2
replacement_thumb: .word 0x2468ace0
half_thumb:        .word 0x000097d5
.org 0x400
