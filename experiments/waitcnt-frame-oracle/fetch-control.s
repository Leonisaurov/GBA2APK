.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start: b body
.space 0xae
.byte 0x96
.org 0xc0
body:
mov r12,#0x04000000
add r11,r12,#0x200
ldr r9,bus_config
strh r9,[r11,#4]
add r12,r12,#0x100
mov r4,#0x02000000
add r4,r4,#0x300
adr r1,payload
adr r2,payload_end
mov r0,#0x03000000
add r0,r0,#0x100
mov r3,r0
copy:
ldr r5,[r1],#4
str r5,[r3],#4
cmp r1,r2
bne copy
.if !IN_WRAM
adr r0,payload
.endif
bx r0
payload:
mov r5,#0x00800000
mov r6,#1024
str r5,[r12]
loop:
subs r6,r6,#1
bne loop
ldrh r5,[r12]
strh r6,[r12,#2]
strh r5,[r4,#4]
mov r7,#1
str r7,[r4]
stop: b stop
payload_end:
bus_config: .word BUSCFG
.section .note.GNU-stack,"",%progbits
