/* Original negative probes: unchanged guest byte copy, safety admission varies. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0x240
boot:
.if variant != 3
    adr r4,table
install:
    ldmia r4!,{r0-r2}
    cmp r0,#0
    swine #0xb0000
    bne install
.endif
    ldr r2,jump
    mov lr,pc
    bx r2
halt: b halt
.org 0x280
table:
    .word body,0x03004000,0x84000040
    .word 0,0,0
jump:
.if variant == 3
    .word body
.else
    .word 0x03004000
.endif
.org 0x800
body:
    ldr r4,timer
    ldr r5,input
    ldr r6,output
    .if variant == 1
    add r5,r5,#0x40000 /* mirrored EWRAM, not canonical */
    .endif
    .if variant == 2
    add r6,r6,#0x8000  /* mirrored IWRAM, not canonical */
    .endif
    ldr r7,report
    mov r0,#0x5a
    strb r0,[r5]
    mov r0,#0x33
    strb r0,[r6]
    mov r2,#1
    mov r0,#0x00800000
    str r0,[r4]
    b kernel
kernel:
    .if pre
    subs r2,r2,#1
    ldrbge r3,[r5],#1
    .if variant == 4
    strbge r3,[r2],#1 /* destination register aliases iteration counter */
    .else
    strbge r3,[r6],#1
    .endif
    .else
    ldrb r3,[r5],#1
    .if variant == 4
    strb r3,[r2],#1 /* destination register aliases iteration counter */
    .else
    strb r3,[r6],#1
    .endif
    subs r2,r2,#1
    .endif
    bgt kernel
    b done
done:
    ldrh r0,[r4]
    str r0,[r7]
    ldrb r0,[r6,#-1]
    str r0,[r7,#4]
    bl mark
mark:
    mov r1,lr,lsr #24
    str r1,[r7,#0x48]
    mov r0,#0x7c000000
    orr r0,r0,#0x00590000
    orr r0,r0,#0x00002a00
    orr r0,r0,#0x000000b1
    str r0,[r7,#20]
    mov r0,#0
terminal: b terminal
.align 2
timer:  .word 0x04000100
report: .word 0x02000b00
input: .word 0x02002000
output: .word 0x03002000
.org 0x900
.org 0x40000
.byte 0
