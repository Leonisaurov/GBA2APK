/* Original guest proving the eight-word write footprint across a physical
   destination boundary. Crossing is an oracle observation, not admission. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    msr cpsr_c,#0x9f
    ldr r4,=0x02000400
    ldr r5,=0x02000600
.if variant < 3
    ldr r7,=0x02040000
    ldr r10,=0x02000000
.else
    ldr r7,=0x06018000
    ldr r10,=0x06010000
.endif
    ldr r9,=0xcafebabe
    ldr r11,=0xb16b00b5
    mov r8,#64
clear:
    sub r8,r8,#4
    sub r6,r7,r8
    str r9,[r6,#-4]
    str r11,[r10,r8]
    cmp r8,#0
    bne clear
    mov r8,#0
    ldr r9,=0x13429abc
init:
    str r9,[r5,r8,lsl #2]
    add r9,r9,#11
    add r8,r8,#1
    cmp r8,#16
    bne init
    mov r0,r5
    sub r1,r7,#32
.if variant == 2 || variant == 5
    add r1,r1,#4
.endif
    mov r2,#8
.if variant == 0 || variant == 3
    mov r2,#1
.endif
    swi 0x0c0000
    ldr r0,[r7,#-36]
    str r0,[r4,#0]
    ldr r0,[r7,#-32]
    str r0,[r4,#4]
    ldr r0,[r7,#-28]
    str r0,[r4,#8]
    ldr r0,[r7,#-4]
    str r0,[r4,#12]
    ldr r0,[r10]
    str r0,[r4,#16]
    ldr r0,[r10,#4]
    str r0,[r4,#0x3c]
    mov r0,#0
    sub r2,r7,#36
    add r3,r7,#8
digest:
    ldr r1,[r2],#4
    eor r0,r1,r0,ror #7
    cmp r2,r3
    bne digest
    str r0,[r4,#0x48]
    ldr r0,=0x7c592ab1
    str r0,[r4,#20]
    mov r0,#0
end: b end
.ltorg
.org 0x40100
