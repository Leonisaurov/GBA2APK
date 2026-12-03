.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
.macro put16 a,v
 ldr r0,=\a
 ldr r1,=\v
 strh r1,[r0]
.endm
.macro put32 a,v
 ldr r0,=\a
 ldr r1,=\v
 str r1,[r0]
.endm
setup:
 ldr r0,=0x03001000
 ldr r1,=0x38383838
 mov r2,#64
fill:
 str r1,[r0],#4
 subs r2,#1
 bne fill
 put16 0x04000084,0x80
 put16 0x04000082,0x0b04+(slow_clock*0x400)
 put16 0x040000c6,0
 put32 0x040000bc,0x03001000
 put32 0x040000c0,0x040000a0
 put16 0x040000c4,4
 put16 0x040000c6,0xb640
 ldr r3,=0x02000600
 ldr r4,=0x04000006
await_start:
 ldrh r5,[r4]
 cmp r5,#32
 bne await_start
 put16 0x04000100,0xfe00
 put16 0x04000104,0
 put16 0x04000106,0x81
 put16 0x04000108,0
 put16 0x0400010a,0x80
 put16 0x04000102,0x80
 str r5,[r3]
 ldr r4,=0x04000108
 b window
window:
 ldrh r5,[r4]
 cmp r5,#horizon
 blo window
 put16 0x04000102,0
 put16 0x04000106,0
 put16 0x040000c6,0
 str r5,[r3,#4]
 mov r0,#0
 str r0,[r3,#8]
 str r0,[r3,#12]
 str r0,[r3,#16]
 ldr r0,=0x7c592ab1
 str r0,[r3,#20]
 mov r0,#0
done:
 b done
.ltorg
.org 0x800
