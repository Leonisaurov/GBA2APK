.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
setup:
 ldr r0,=0x0600000c
 ldr r1,=0x7fff
 strh r1,[r0]
 ldr r0,=0x04000020
 mov r1,#0x100
 strh r1,[r0]
 mov r1,#0
 strh r1,[r0,#6]
 ldr r0,=0x04000000
 ldr r1,=0x403
 strh r1,[r0]
 ldr r0,=0x03000200
 mov r1,#0x100
 strh r1,[r0]
 mov r1,#0x200
 strh r1,[r0,#2]
 mov r1,#0x300
 strh r1,[r0,#4]
 ldr r2,=0x040000b0
 str r0,[r2]
 ldr r0,=0x04000028
 str r0,[r2,#4]
 ldr r0,=0xe0400003
 str r0,[r2,#8]
idle:b idle
.ltorg
.org 0x1000
