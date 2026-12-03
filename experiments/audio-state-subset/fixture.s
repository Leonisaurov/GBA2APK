.syntax unified
.cpu arm7tdmi
.arm
.global _start,audio_loop
_start: b boot
.org 0xb2
.byte 0x96
.org 0xc0
boot:
    mov r8,#0x02000000
    mov r9,#0x04000000
    mov r2,#0
    mov r0,#0x80
    strh r0,[r9,#0x84]
    ldr r0,mixer
    strh r0,[r9,#0x80]
    ldr r0,pulse
    strh r0,[r9,#0x68]
    ldr r0,trigger
    strh r0,[r9,#0x6c]
audio_loop:
    add r2,r2,#1
    str r2,[r8]
    b audio_loop
.align 2
mixer: .word 0x2277
pulse: .word 0xc280 @ square 2: duty 50%, vol 12, falling envelope step 2
trigger: .word 0x86b7 @ frequency code 1719, no length stop
