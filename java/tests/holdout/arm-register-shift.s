/* ARM7TDMI register-shift pipeline and conditional flags. Rs is never R15. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b test
.org 0xb2
.byte 0x96
.org 0x200
test:
    ldr r7, report
    mov r2,#0x100          @ low eight bits == 0, preserves old C
    msr cpsr_f,#0x30000000 @ C and V
rm_pc:
    movs r3,pc,ror r2
    str r3,[r7]
    mrs r5,cpsr
    str r5,[r7,#4]
    mov r2,#1
    mov r1,#8
rn_pc:
    adds r3,pc,r1,lsl r2
    str r3,[r7,#8]
    mrs r5,cpsr
    str r5,[r7,#12]
    mov r2,#0x120          @ low eight bits == 32, not 0
    mov r1,#1
    mov r3,#0x44
    msr cpsr_f,#0x10000000 @ EQ false; V set, C clear
    movseq r3,r1,lsl r2
    str r3,[r7,#16]
    mrs r5,cpsr
    str r5,[r7,#0x3c]
    msr cpsr_f,#0x50000000 @ EQ true; V set, C clear
    movseq r3,r1,lsl r2
    str r3,[r7,#0x40]
    mrs r5,cpsr
    str r5,[r7,#0x44]
imm_pc:
    mov r3,pc,lsl #0       @ control: immediate shift uses PC+8
    str r3,[r7,#0x48]
    mov r0,#0x7c000000
    orr r0,r0,#0x00590000
    orr r0,r0,#0x2a00
    orr r0,r0,#0xb1
    str r0,[r7,#20]
    mov r0,#0
1:  b 1b
report: .word 0x02000b00
.org 0x40000
.byte 0
