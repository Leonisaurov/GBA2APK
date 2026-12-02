/* Independent ARMv4T fixture, assembled and linked without GBA2APK. */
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
    ldr r8, result_ptr
    ldr r6, canary
    str r6, [r8]
    str r6, [r8, #12]
    str r6, [r8, #0x3c]
    str r6, [r8, #0x48]
    mov r0, #7
    str r0, [r8, #4]
    mov r0, #11
    str r0, [r8, #8]

    add r4, r8, #4
    ldr r9, dma3
    ldr r0, source_a
    ldr r2, dest_a
    ldr r5, control32
    stmia r9, {r0,r2,r5}
    ldr r12, entry_a
    mov lr, pc
    bx r12

    add r4, r8, #8
    ldr r9, dma3
    ldr r0, source_b
    ldr r2, dest_b
    ldr r5, control16
    stmia r9!, {r0,r2,r5}
    ldr r12, entry_b
    mov lr, pc
    bx r12

    str r9, [r8, #16]
    ldr r0, resource
    ldr r1, asset_dest
    swi 0x140000
    ldr r0, sig
    str r0, [r8, #20]
    mov r0, #0
terminal:
    b terminal
.align 2
result_ptr: .word 0x02000000
canary:     .word 0x5aa55aa5
dma3:       .word 0x040000d4
source_a:   .word callback_a
source_b:   .word callback_b
dest_a:     .word 0x02003000
dest_b:     .word 0x03002000
control32:  .word 0x84000008
control16:  .word 0x80000010
entry_a:    .word 0x02003001
entry_b:    .word 0x03002001
resource:   .word packed
asset_dest: .word 0x02000040
sig:        .word 0x7c592ab1

.org 0x500
.thumb
callback_a:
    ldr r0, [r4]
    adds r0, #3
    str r0, [r4]
    bx lr
.org 0x580
callback_b:
    ldr r0, [r4]
    adds r0, #5
    str r0, [r4]
    bx lr
.org 0x640
packed:
    .byte 0x30,8,0,0
    .byte 0x81,0xaa,0x03,0x11,0x22,0x33,0x44
.org 0x700
