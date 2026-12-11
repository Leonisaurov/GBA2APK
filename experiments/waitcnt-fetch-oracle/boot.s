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
mov r0,#0x04000000
add r1,r0,#0x200
ldr r2,waitcnt
strh r2,[r1,#4]
add r0,r0,#0x100
mov r4,#0x02000000
add r4,r4,#0x300
ldr r1,payload_pointer
ldr r2,payload_limit
.if WRAM
mov r3,#0x03000000
add r3,r3,#0x100
mov r5,r3
copy:
ldr r6,[r1],#4
str r6,[r5],#4
cmp r1,r2
bne copy
.if T32
add r3,r3,#1
.endif
.else
ldr r3,entry_pointer
.endif
bx r3
entry_pointer: .word payload + T32
payload_pointer: .word payload
payload_limit: .word payload_end
waitcnt: .word CFG
.balign 4
payload:
.if T32
.thumb
movs r1,#128
lsls r1,r1,#16
.else
mov r1,#0x00800000
.endif
str r1,[r0]
.rept 256
.if REFILL
b 1f
nop
1:
.else
nop
.endif
.endr
ldrh r1,[r0]
.if T32
movs r2,#0
movs r3,#1
.else
mov r2,#0
mov r3,#1
.endif
strh r2,[r0,#2]
strh r1,[r4,#4]
str r3,[r4]
done: b done
.balign 4
payload_end:
.section .note.GNU-stack,"",%progbits
