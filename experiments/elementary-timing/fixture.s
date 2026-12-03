/* Original timer-report fixture; no commercial assets. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0x240
boot:
    .if ram
    adr r4, table
copy:
    ldmia r4!,{r0-r2}
    cmp r0,#0
    swine #0xb0000
    bne copy
    .endif
    ldr r2,ptr
    mov lr,pc
    bx r2
halt: b halt
.org 0x280
table:
.if ram
    .word kernel,0x03004000,0x84000080
.endif
    .word 0,0,0
ptr:
.if ram
    .word 0x03004000 + thumb
.else
    .word kernel + thumb
.endif

.org 0x800
.if thumb
.thumb
.endif
kernel:
    ldr r4,timer
    ldr r5,data_address
    ldr r7,report
    ldr r0,waitcnt
    movs r1,#0x14
    strh r1,[r0]
    movs r6,#0x5a
    strb r6,[r5]
    movs r6,#0x33
    movs r1,#128
    lsls r1,r1,#16
    str r1,[r4]
    cmp r6,#1
    b body
body:
    .rept 16
    .if kind==0
        ldrb r6,[r5]
    .elseif kind==1
        strb r6,[r5]
    .elseif kind==5
        ldr r6,[r5]
    .elseif kind==2
        beq 91f
91:     nop
    .elseif kind==3
        bne 91f
91:     nop
    .else
        bne 91f
        nop
91:     nop
    .endif
    .endr
    b sample
sample:
    ldrh r0,[r4]
    str r0,[r7]
    ldrb r0,[r5]
    .if kind==0 || kind==5
        movs r0,r6
    .endif
    str r0,[r7,#4]
    bl mark_region
mark_region:
    mov r1,lr
    lsrs r1,r1,#24
    str r1,[r7,#0x48]
    movs r0,#0x7c
    lsls r0,r0,#8
    adds r0,#0x59
    lsls r0,r0,#8
    adds r0,#0x2a
    lsls r0,r0,#8
    adds r0,#0xb1
    str r0,[r7,#20]
    movs r0,#0
stop: b stop
.align 2
timer:        .word 0x04000100
data_address: .word target
report:       .word 0x02000b00
waitcnt:      .word 0x04000204
/* Pad copied code bank and disable mGBA's multiboot heuristic. */
.org 0xa00
.org 0x40000
.byte 0
