.syntax unified
.cpu arm7tdmi
.arm
.section .text
b boot
.org 0xb2
.byte 0x96
.org 0xc0
boot:
 ldr r0,=0x04000000
 mov r1,#0x100
 strh r1,[r0,#0x20]
 strh r1,[r0,#0x26]
 ldr r0,=0x05000000
 ldr r1,=0x001e
 strh r1,[r0,#2]
 ldr r1,=0x03c0
 strh r1,[r0,#4]
 ldr r1,=0x7800
 strh r1,[r0,#6]
 ldr r1,=0x3def
 strh r1,[r0,#8]
 ldr r0,=0x08000201
 bx r0
.pool
.org 0x200
.thumb
@ Write only into the hidden page. Commit uses a real button check.
 ldr r2,io
 ldr r3,display_page1
 strh r3,[r2]
 ldr r0,frame0
 ldr r1,page0
 ldr r3,loader
 mov lr,r3
 .hword 0xf800
 ldr r2,io
 ldr r3,display_page0
 strh r3,[r2]
 ldr r0,frame1
 ldr r1,page1
 ldr r3,loader
 mov lr,r3
 .hword 0xf800
 ldr r0,io
 ldr r1,keys
 ldr r2,display_page0
 ldr r3,display_page1
 movs r5,#1
choose:
 ldrh r4,[r1]
 tst r4,r5
 beq pressed
 strh r2,[r0]
 b choose
pressed:
 strh r3,[r0]
 b choose
.align 2
io: .word 0x04000000
display_page1: .word 0x0414
display_page0: .word 0x0404
frame0: .word 0x08001000
frame1: .word 0x0800b000
page0: .word 0x06000000
page1: .word 0x0600a000
loader: .word 0x08000300
keys: .word 0x04000130
.org 0x300
@ Ordinary packed word copy. No special upload opcode.
.hword 0xb500,0xb430,0x1c04,0x1c0d,0x8820,0x2800,0xd109,0x8860,0x0080,0x2100,0x3404
.hword 0x4288,0xd004,0x5862,0x506a,0x3104,0xe7f9,0xe7ff,0xbc30,0xbc01,0x4700
.org 0x1000
.hword 0,9600
.space 38400
.org 0xb000
.hword 0,9600
.space 38400
.align 2
