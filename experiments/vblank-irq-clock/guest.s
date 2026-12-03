.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b start
.org 0xb2
.byte 0x96
.org 0x200
start:
 msr cpsr_c,#0xdf
 mov r0,#0
 cmp r0,r0
 bvs handler
 ldr r1,=0x03007ffc
 ldr r2,=handler
 str r2,[r1]
 ldr r1,=0x04000100
 strh r0,[r1]
 mov r2,#0x81
 strh r2,[r1,#2]
 ldr r1,=0x04000004
 mov r2,#8
 strh r2,[r1]
 ldr r1,=0x04000200
 mov r2,#1
 strh r2,[r1]
 strh r2,[r1,#8]
 msr cpsr_c,#0x1f
idle:b idle
.ltorg
handler:
 ldr r0,=0x02002000
 ldr r1,[r0]
 cmp r1,#8
 bhs ack
 ldr r2,=0x04000100
 ldrh r3,[r2]
 add r2,r0,r1,lsl #2
 strh r3,[r2,#4]
 ldr r3,=0x04000006
 ldrh r3,[r3]
 strh r3,[r2,#6]
 add r1,r1,#1
 str r1,[r0]
 tst r1,#1
 bne ack
 // Control stream has the same guest clock but records alternate IRQs.
 ldr r3,[r2,#4]
 add r0,r0,#64
 mov r1,r1,lsr #1
 str r1,[r0]
 str r3,[r0,r1,lsl #2]
ack:
 ldr r0,=0x04000202
 mov r1,#1
 strh r1,[r0]
 bx lr
.ltorg
.org 0x1000
