/* Timed cartridge data-load region with one naturally pending Timer0 IRQ. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    msr cpsr_c,#0x1f
    ldr r7, result
    ldr r0, vector
    ldr r1, handler
    str r1,[r0]
    ldr r0, waitcnt
    ldr r1, wait_value
    strh r1,[r0]
    ldr r4, timer
    ldr r5, irq
    mov r1,#8
    strh r1,[r5]
    mov r1,#1
    strh r1,[r5,#8]
    ldr r2, initial_timer
    ldr r1, branch_key
    bx r1
.align 2
result: .word 0x02000a00
vector: .word 0x03007ffc
handler: .word irq_handler
waitcnt: .word 0x04000204
wait_value: .word wait_value_arg
timer: .word 0x04000100
irq: .word 0x04000200
initial_timer: .word 0x00c00000+timer_reload
branch_key: .word measure+use_thumb

.org 0x300
.if use_thumb
.thumb
measure:
    movs r3,#0
timer_start:
    str r2,[r4]
.macro read_one id
dense_load_\id:
    ldr r6, cartridge_word
dense_nop_\id:
    nop
dense_write_\id:
    str r6,[r7,#12]
dense_inc_\id:
    adds r3,#1
.endm
.else
.arm
measure:
    mov r3,#0
timer_start:
    str r2,[r4]
.macro read_one id
dense_load_\id:
    ldr r6, cartridge_word
dense_nop_\id:
    nop
dense_write_\id:
    str r6,[r7,#12]
dense_inc_\id:
    add r3,r3,#1
.endm
.endif
    read_one 0
    read_one 1
    read_one 2
cut_three:
    read_one 3
    read_one 4
    read_one 5
cut_six:
    read_one 6
    read_one 7
    read_one 8
cut_nine:
    read_one 9
    read_one 10
    read_one 11
.if use_thumb
    ldr r0, finish_key
    bx r0
.else
    b finish
.endif
.align 2
finish_key: .word finish

.org 0x500
.arm
finish:
    str r3,[r7,#0x40]
    ldrh r0,[r4]
    str r0,[r7,#16]
    mov r0,pc
    mov r0,r0,lsr #24
    str r0,[r7,#0x48]
poll_irq:
    ldr r0,[r7,#4]
    cmp r0,#0
    beq poll_irq
    mov r0,#0x7c000000
    orr r0,r0,#0x00590000
    orr r0,r0,#0x2a00
    orr r0,r0,#0xb1
    str r0,[r7,#20]
    mov r0,#0
terminal: b terminal

.org 0x600
irq_handler:
    str r3,[r7,#0x3c]
    ldrh r0,[r5,#2]
    str r0,[r7,#4]
    mov r1,#8
    strh r1,[r5,#2]
    ldrh r1,[r4]
    str r1,[r7]
    ldr r0,[r7,#12]
    str r0,[r7,#8]
    mov r1,#0
    strh r1,[r4,#2]
    bx lr
.org 0x700
cartridge_word: .word 0x5aa57491
/* None of these instructions is reached by the guest. Seeding them
 * before traversal adds block entries without modifying the measured path. */
.org 0x750
.if use_thumb
.thumb
.else
.arm
.endif
seed_three: b cut_three
seed_six:   b cut_six
seed_nine:  b cut_nine
seed_dense_timer: b timer_start
.irp id,0,1,2,3,4,5,6,7,8,9,10,11
seed_dense_load_\id: b dense_load_\id
seed_dense_nop_\id: b dense_nop_\id
seed_dense_write_\id: b dense_write_\id
seed_dense_inc_\id: b dense_inc_\id
.endr
.org 0x40000
.byte 0
