/* Tests an ARM IWRAM branch and byte bus traffic without BIOS/IRQ during measurement.
   Compare equal instrumented entry/return paths; timer starts outside the kernel. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    ldr r0,=bank
    ldr r1,=0x03001000
    ldr r2,=0x04000014
    swi 0x0b0000             /* 20 words, validated executable startup install */
    msr cpsr_c,#0x9f
    ldr r4,=0x04000200
    mov r6,#0
    strh r6,[r4]
    strh r6,[r4,#8]
    ldr r4,=0x02000400
    ldr r5,=0x04000100       /* timer 0, no prescaler; no timer IRQ */
    ldr r0,=0x03002000
.if variant == 4
    ldr r1,=0x03002800       /* unsupported source region stays legacy */
.else
    ldr r1,=0x02000600
.endif
    ldr r3,=0x6542e187
    str r3,[r1]
    ldr r3,=0xa5a5a5a5
    str r3,[r0]
.if variant == 10 || variant == 11
    mov r2,#0
.elseif variant == 0 || variant == 3 || variant == 6 || variant == 9
    mov r2,#1
.else
    mov r2,#4
.endif
    mov r6,#0x00800000
    str r6,[r5]             /* reload 0, enable */
    ldrh r8,[r5]
    ldr r3,=0x03001000
    mov lr,pc
    bx r3
    ldrh r9,[r5]
    sub r9,r9,r8
    str r9,[r4]
    ldr r6,=0x03002000
    ldr r3,[r6]
    str r3,[r4,#4]
    str r0,[r4,#8]
    str r1,[r4,#12]
    str r2,[r4,#16]
    mov r6,#0x7c000000
    orr r6,r6,#0x00590000
    orr r6,r6,#0x00002a00
    orr r6,r6,#0x000000b1
    str r6,[r4,#20]
    mov r6,#0
end: b end
.ltorg
.org 0x400
bank:
.if variant == 8
    .rept 4
    subs r2,r2,#1
    ldrbge r3,[r1],#1
    strbge r3,[r0],#1
    nop
    .endr
.elseif variant >= 6
predicated_loop:
    subs r2,r2,#1
.if variant == 11
    nop
    nop
.else
    ldrbge r3,[r1],#1
    strbge r3,[r0],#1
.endif
.if variant == 9 || variant == 11
    nop
.else
    bgt predicated_loop
.endif
.elseif variant == 2
    .rept 4
    ldrb r3,[r1],#1
    strb r3,[r0],#1
    subs r2,r2,#1
    nop
    .endr
.else
loop:
    ldrb r3,[r1],#1
    strb r3,[r0],#1
    subs r2,r2,#1
.if variant == 3
    nop
.elseif variant == 5
    bne loop                 /* same data effects, an unadmitted branch form */
.else
    bgt loop
.endif
.endif
    bx lr
    .space 80-(.-bank),0
/* Avoid the libretro auto-detection treating a tiny file as multiboot. */
.org 0x40100
