/* Original ARM SWI 0x11 then immediate DMA3 to VRAM's tail mirror. */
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
    ldr r5,=0x02005400
    ldr r6,=0x06010040
    ldr r7,=0x06018040
    ldr r8,=0x040000d4
    ldr r9,=0xc738123f
    str r9,[r6,#-4]
    str r9,[r6,#16]
    ldr r0,=asset
    mov r1,r5
    swi 0x110000
    str r5,[r8]
    str r7,[r8,#4]
    ldr r1,=0x84000004
    str r1,[r8,#8]
    ldr r0,[r6,#-4]
    str r0,[r4]
    ldr r0,[r6]
    str r0,[r4,#4]
    ldr r0,[r6,#4]
    str r0,[r4,#8]
    ldr r0,[r6,#8]
    str r0,[r4,#12]
    ldr r0,[r6,#12]
    str r0,[r4,#16]
    ldr r0,[r6,#16]
    str r0,[r4,#0x3c]
    ldr r0,[r7]
    str r0,[r4,#0x40]
    ldr r0,[r7,#12]
    str r0,[r4,#0x44]
    ldr r0,[r5]
    str r0,[r4,#0x48]
    ldr r0,=0x7c592ab1
    str r0,[r4,#20]
    mov r0,#0
end: b end
.ltorg
.balign 4
asset:
.word 0x1010
.byte 0,0xba,0xa7,0x80,0xed,0xce,0x2b,0x14,0x71
.byte 0,0x52,0xbf,0x98,0x85,0xe6,0xc3,0x2c,0x9
.org 0x40100
