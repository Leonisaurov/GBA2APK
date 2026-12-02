/* LDMIA R4!,{R0,SP,LR,PC}^ restores Thumb and changes the visible bank. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b test
.org 0xb2
.byte 0x96
.org 0x200
test:
    ldr r7, report
    mov r1,pc
    mov r1,r1,lsr #24
    str r1,[r7,#0x48]
    msr cpsr_c,#0x1f
    ldr sp, user_sp
    mov lr,#0x66
    msr cpsr_c,#0x92
    ldr r4, frame_addr
    ldr r0, new_r0
    ldr r1, irq_sp
    ldr r2, irq_lr
    ldr r3, resume_address  @ even target: T comes from SPSR, not PC bit 0
    stmia r4,{r0-r3}
    ldr r3, saved
    msr spsr_fc,r3
    cmp r0,r0
    ldmiane r4!,{r0,sp,lr,pc}^
    str r4,[r7,#0x40]   @ false predicate must not update r4
    ldmia r4!,{r0,sp,lr,pc}^
    b .                @ cannot fall through
.align 2
report: .word 0x02000b00
frame_addr: .word 0x02000c00
user_sp: .word 0x03007d00
new_r0: .word 0xa5a51827
irq_sp: .word 0x03007b00
irq_lr: .word 0x0927307a
saved: .word 0xa000003f
resume_address: .word resume_phys
seed_thumb:
.if seed
    .word resume_thumb
.else
    .word 0
.endif
.thumb
resume_phys:
.thumb_func
resume_thumb:
    str r0,[r7]
    mov r0,sp
    str r0,[r7,#4]
    mov r0,lr
    str r0,[r7,#8]
    str r4,[r7,#12]
    ldr r3, tail_ptr
    bx r3
.align 2
tail_ptr: .word tail
.arm
tail:
    mrs r0,cpsr
    str r0,[r7,#16]
    msr cpsr_c,#0x92
    str sp,[r7,#0x3c]
    str lr,[r7,#0x44]
    mov r0,#0x7c000000
    orr r0,r0,#0x00590000
    orr r0,r0,#0x2a00
    orr r0,r0,#0xb1
    str r0,[r7,#20]
    mov r0,#0
1:  b 1b
.org 0x40000
.byte 0
