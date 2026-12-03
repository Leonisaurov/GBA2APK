/* Original 8-bit Huffman: two leaves, declared output below one word. */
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
    ldr r5,=0x02005000
    ldr r2,=0x13579bdf
    str r2,[r5,#-4]
    str r2,[r5]
    str r2,[r5,#4]
    ldr r0,=packed
    ldr r1,=0x02005000
call_swi:
    swi 0x130000
    ldr r2,[r5,#-4]
    str r2,[r4]
    ldr r2,[r5]
    str r2,[r4,#4]
    ldr r2,[r5,#4]
    str r2,[r4,#8]
    str r0,[r4,#12]
    str r1,[r4,#16]
    ldr r2,=0x7c592ab1
    str r2,[r4,#20]
    mov r2,#0
end: b end
.ltorg
.balign 4
packed:
.word 0x00000328
.byte 1,0xc0,0x15,0x63
.word 0x5a000000
.org 0x40100
