/* Original matrix fixture; no retail cartridge material.
 * CPP is not required; assembler definitions select the layout and stream. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org BOOT
boot:
    msr cpsr_c,#0x9f
    ldr r4,=0x02000400
    ldr r5,=DEST
    ldr r2,=0x13579bdf
    str r2,[r5,#-4]
    str r2,[r5,#ROUNDED]
    .if THUMB
    adr r3,thumb_call+1
    bx r3
    .balign 4
    .thumb
thumb_call:
    ldr r0,=packed
    ldr r1,=DEST
call_swi:
    swi 0x13
    adr r3,post
    bx r3
    .balign 4
    .arm
    .else
    ldr r0,=packed
    ldr r1,=DEST
call_swi:
    swi 0x130000
    .endif
post:
    ldr r2,[r5,#-4]
    str r2,[r4]
    ldr r2,[r5,#ROUNDED-4]
    str r2,[r4,#4]
    ldr r2,[r5,#ROUNDED]
    str r2,[r4,#8]
    str r0,[r4,#12]
    str r1,[r4,#16]
    ldr r2,[r5]
    str r2,[r4,#0x3c]
    .if ROUNDED > 4
    ldr r2,[r5,#4]
    str r2,[r4,#0x40]
    .endif
    .if ROUNDED > 8
    ldr r2,[r5,#8]
    str r2,[r4,#0x44]
    .endif
    .if ROUNDED > 12
    ldr r2,[r5,#12]
    str r2,[r4,#0x48]
    .endif
    ldr r2,=0x7c592ab1
    str r2,[r4,#20]
    mov r2,#0
end: b end
.ltorg
.org PACKED
packed:
.word (DECLARED<<8)|0x20|BITS
.if DEPTH == 3
.byte 7,0,0,1,0xc1,0xc2,0xc2,0xc3
.if BITS == 4
.byte 1,2,3,4,5,6,7,8
.else
.byte 0x11,0x22,0x33,0x44,0x55,0x66,0x77,0x88
.endif
.else
.byte 3,0,0xc0,0xc1
.if BITS == 4
.byte 1,6,11,14
.else
.byte 0x21,0x63,0xb7,0xf4
.endif
.endif
/* Fixed-depth paths. Adjacent source words differ, so a skipped refill
 * cannot happen to decode a repeated first-word pattern. */
.word 0x39bc724e,0xe4a9c675,0x927f36bc
.org 0x40100
