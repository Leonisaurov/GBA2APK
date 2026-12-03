.syntax unified
.cpu arm7tdmi
.arm
.global _start,visual_loop
_start: b boot
.org 0xb2
.byte 0x96
.org 0xc0
boot:
    mov r8,#0x02000000
    mov r9,#0x04000000
    mov r10,#0x06000000
    ldr r0,display
    strh r0,[r9]
    add r9,r9,#0x100
    mov r2,#0
    ldr r1,timerconfig
    str r1,[r9]
    @ OBJ palette index 1 is red. Only object 0 uses visible bitmap tile 512.
    ldr r5,objpal
    mov r0,#31
    strh r0,[r5]
    mov r5,#0x07000000
    mov r0,#40
    strh r0,[r5]
    strh r0,[r5,#2]
    mov r0,#512
    strh r0,[r5,#4]
    add r5,r10,#0x14000
    ldr r0,objpattern
    str r0,[r5]
    str r0,[r5,#4]
    str r0,[r5,#8]
    str r0,[r5,#12]
    str r0,[r5,#16]
    str r0,[r5,#20]
    str r0,[r5,#24]
    str r0,[r5,#28]
    @ Single square channel PSG, no FIFO or DMA.
    mov r7,#0x04000000
    mov r0,#0x80
    strh r0,[r7,#0x84]
    ldr r0,mixer
    strh r0,[r7,#0x80]
    ldr r0,pulse
    strh r0,[r7,#0x68]
    ldr r0,trigger
    strh r0,[r7,#0x6c]
visual_loop:
    ldrh r3,[r9,#0x30]
    ldrh r4,[r9]
    tst r3,#1
    addeq r2,r2,#7
    addne r2,r2,#1
    str r2,[r8]
    str r4,[r8,#4]
    and r5,r2,#31
    orr r5,r5,#0x400
    strh r5,[r10]
    b visual_loop
.align 2
timerconfig: .word 0x0081f9a7
display: .word 0x1403
objpal: .word 0x05000202
objpattern: .word 0x11111111

mixer: .word 0x2277
pulse: .word 0xc280
trigger: .word 0x86b7
