/* SPDX-License-Identifier: CC0-1.0. Original emulated GBA fixture, no retail content. */
.syntax unified
.cpu arm7tdmi
.arm
.section .text.entry,"ax",%progbits
.global _start
_start:
    b entry
    .space 0x9c
    .ascii "COOP LAB V4 "
    .ascii "QDV400"
    .byte 0x96,0,0
    .space 11
entry:
    ldr sp,=0x03007f00
    bl main
1:  b 1b
