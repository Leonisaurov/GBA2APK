/* SPDX-License-Identifier: CC0-1.0 */
/* Minimal emulator-only cartridge header; no proprietary boot logo. */
.syntax unified
.cpu arm7tdmi
.arm
.section .text.entry,"ax",%progbits
.global _start
_start:
    b start
    .space 0x9c
    .ascii "MAKER2ROUND "
    .ascii "M2REHB"
    .byte 0x96,0,0
    .space 11
start:
    ldr sp,=0x03007f00
    bl main
1:  b 1b
