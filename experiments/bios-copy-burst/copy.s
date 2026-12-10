/* Standalone ARM BIOS transfer into WRAM. Input words deliberately differ,
   so the forward-overlap witnesses discriminate word versus block copies. */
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
    ldr r6,=0x02000800
    ldr r7,=0x13429abc
    ldr r9,=0xcafebabe
    str r9,[r6,#-4]
    mov r8,#0
init:
    str r7,[r5,r8,lsl #2]
    str r9,[r6,r8,lsl #2]
    add r7,r7,#11
    add r8,r8,#1
    cmp r8,#20
    bne init
    mov r0,r5
.if variant == 9 || variant == 10 || variant == 11
    add r6,r5,#4
.endif
    mov r1,r6
.if variant == 12 || variant == 13
    add r0,r0,#1
    add r1,r1,#1
.endif
.if variant == 0 || variant == 13
    mov r2,#3
    swi 0x0b0000
.elseif variant == 1 || variant == 11
    ldr r2,=0x04000003
    swi 0x0b0000
.else
.if variant == 2
    mov r2,#0
.elseif variant == 3 || variant == 12
    mov r2,#1
.elseif variant == 4
    mov r2,#7
.elseif variant == 5 || variant == 9
    mov r2,#8
.elseif variant == 6 || variant == 10
    mov r2,#9
.elseif variant == 7
    ldr r2,=0x01000001
.elseif variant == 8
    ldr r2,=0x01000009
.endif
    swi 0x0c0000
.endif
    str r0,[r4,#0x3c]
    str r1,[r4,#0x40]
    str r2,[r4,#0x44]
    ldr r0,[r6,#-4]
    str r0,[r4,#0]
    ldr r0,[r6]
    str r0,[r4,#4]
    ldr r0,[r6,#4]
    str r0,[r4,#8]
    ldr r0,[r6,#28]
    str r0,[r4,#12]
    ldr r0,[r6,#32]
    str r0,[r4,#16]
    mov r0,#0
    mov r1,#0
digest:
    ldr r2,[r6,r1,lsl #2]
    eor r0,r2,r0,ror #7
    add r1,r1,#1
    cmp r1,#17
    bne digest
    str r0,[r4,#0x48]
    ldr r0,=0x7c592ab1
    str r0,[r4,#20]
    mov r0,#0
end: b end
.ltorg
.org 0x40100
