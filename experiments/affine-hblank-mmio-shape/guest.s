.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
setup:
 ldr r0,=0x03000220
 mov r1,#0x300
 strh r1,[r0]
 mov r1,#0x400
 strh r1,[r0,#2]
 mov r1,#0x500
 strh r1,[r0,#4]
 mov r1,#0x600
 strh r1,[r0,#6]
 ldr r2,=0x04000038
 mov r1,#1
 strh r1,[r2,#2]
 ldr r1,=0x040000d4
 str r0,[r1]
 str r2,[r1,#4]
 ldr r0,=0xe0400004
 str r0,[r1,#8]
idle:b idle
.ltorg
.org 0x1000
