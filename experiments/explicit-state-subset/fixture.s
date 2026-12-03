.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0xc0
boot:
    mov r8,#0x02000000
    mov r9,#0x04000000
    add r9,r9,#0x100
    mov r2,#0
    ldr r1,timerconfig
    str r1,[r9]
loop:
    ldrh r3,[r9,#0x30]
    ldrh r4,[r9]
    tst r3,#1
    addeq r2,r2,#7
    addne r2,r2,#1
    str r2,[r8]
    str r4,[r8,#4]
    b loop
.align 2
timerconfig: .word 0x0081f9a7
