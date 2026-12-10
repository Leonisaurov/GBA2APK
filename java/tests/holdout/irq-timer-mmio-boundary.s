.syntax unified
.cpu arm7tdmi
.arm
.global _start, first_store, last_store
_start: b prepare
.org 0xb2
.byte 0x96
.org 0x200
prepare:
    msr cpsr_c,#0x1f
    ldr sp,system_stack
    ldr r0,vector_address
    ldr r1,handler_addr
    str r1,[r0]
    ldr r4,interrupt_io
    mov r2,#0
    strh r2,[r4,#8]
    mov r2,#8
    strh r2,[r4]
    mov r2,#1
    strh r2,[r4,#8]
    ldr r0,timer_value
    mov r2,#0
    mov r5,#0
    ldr r3,result_ram
    ldr r6,signature
    str r6,[r3,#20]
    ldr r6,branch_thumb
    bx r6
.align 2
system_stack:.word 0x03007f00
vector_address:.word 0x03007ffc
handler_addr:.word handler
interrupt_io:.word 0x04000200
timer_value:.word 0x00c0ffe8
result_ram:.word 0x02000600
signature:.word 0x7c592ab1
branch_thumb:.word window+1
.thumb
window:
    ldr r1,timer_base
    ldr r6,second_value
.if overwrite_base
    /* Statically recognizable base change, but original literal now stale. */
    adds r1,#4
    subs r1,#4
.endif
first_store:
    str r0,[r1]
    .rept 10
    adds r5,#1
    .endr
 .if use_half
sample_timer:
    ldrh r7,[r1]
last_store:
    strh r6,[r1,#6]
 .else
last_store:
    str r6,[r1,#4]
 .endif
    b done
done:
    str r5,[r3]
loop:
    b loop
.align 2
timer_base:.word timer_base_arg
second_value:.word 0x00801111
.arm
.org 0x500
handler:
    str r5,[r3,#4]
    ldrh r0,[r1,#6]
    str r0,[r3,#12]
    str r2,[r1]
    mov r0,#8
    strh r0,[r4,#2]
    ldr r0,[r3,#8]
    add r0,r0,#1
    str r0,[r3,#8]
    bx lr
.org 0x600
