/* Same instruction count and cartridge PC; only the timed load differs. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    ldr r7, report
    ldr r4, timer
    ldr r5, iwram
    ldr r6, value
    str r6,[r5]
    ldr r0, waitcnt
    ldr r1, wait_value
    strh r1,[r0]
    ldr r1, enable
    mov r6,#0
    cmp r6,#1        /* Z=0; EQ must neither read nor write. */
    str r1,[r4]
    b timed_load
timed_load:
    .rept 16
    .if kind==0
    ldreq r6,value
    .elseif kind==1
    ldr r6,[r5]
    .else
    ldr r6,value
    .endif
    .endr
    b sample
sample:
    ldrh r0,[r4]
    str r0,[r7]
    str r6,[r7,#4]
    mov r0,#0x7c000000
    orr r0,r0,#0x00590000
    orr r0,r0,#0x2a00
    orr r0,r0,#0xb1
    str r0,[r7,#20]
    mov r0,#0
1:  b 1b
.align 2
report: .word 0x02000b00
timer: .word 0x04000100
iwram: .word 0x03002000
waitcnt: .word 0x04000204
wait_value: .word 0x0014
enable: .word 0x00800000
value: .word 0x5aa53819
.org 0x400
