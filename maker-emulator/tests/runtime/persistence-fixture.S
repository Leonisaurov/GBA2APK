/* Self-authored public-domain cartridge fixture; no BIOS or commercial data. */
.syntax unified
.arm
.section .text
.global _start
_start:
 b entry
.org 0xa0
.ascii "MAKER SMOKE!"
.org 0xb2
.byte 0x96
.org 0xc0
entry:
 ldr r0, =0x04000000
 ldr r1, =0x0403
 strh r1,[r0]
 ldr r0, =0x0e000000
 ldrb r2,[r0]
 cmp r2,#0x13
 moveq r3,#31
 beq render
 mov r2,#0x13
 strb r2,[r0]
 ldr r3, =0x03e0
render:
 ldr r0, =0x06000000
 strh r3,[r0]
hold:
 b hold
.ltorg
.org 0x180
.ascii "SRAM_V113"
.org 0x1ff
.byte 0
