/* Original standalone ARM guest: SWI 0x11 into WRAM, only one literal. */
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
    mov r0,#0x5e
    strb r0,[r5,#-1]
    mov r0,#0x5f
    strb r0,[r5,#1]
    ldr r0,=packed
    mov r1,r5
    swi 0x110000
    ldrb r2,[r5,#-1]
    str r2,[r4]
    ldrb r2,[r5]
    str r2,[r4,#4]
    ldrb r2,[r5,#1]
    str r2,[r4,#8]
    ldr r2,=0x7c592ab1
    str r2,[r4,#20]
    mov r2,#0
end: b end
.ltorg
.align 2
packed: .word 0x110
.byte 0,0xad,0xfa,0xce
.org 0x40100
