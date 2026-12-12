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
add r5,r0,#0x200
ldr r6,waitcnt
strh r6,[r5,#4]
add r0,r0,#0x100
ldr r1,operand
mov r4,#0x02000000
add r4,r4,#0x300
ldr r2,value
.if TARGET == 1 || TARGET == 2
str r2,[r1]
.endif
mov r5,#1
mov r6,#0x00800000
mov r7,#0
.if WRAM
ldr r3,payload_pointer
ldr r2,payload_limit
mov r8,#0x03000000
add r8,r8,#0x100
mov r9,r8
copy:
ldr r10,[r3],#4
str r10,[r9],#4
cmp r3,r2
bne copy
mov r3,r8
.if T32
add r3,r3,#1
.endif
.else
ldr r3,entry
.endif
mov r2,#0
bx r3
.balign 4
entry: .word payload + T32
payload_pointer: .word payload
payload_limit: .word payload_end
waitcnt: .word CFG
value: .word 0xcafe5a31
.if TARGET == 1
operand: .word 0x03000700
.elseif TARGET == 2
operand: .word 0x02000100
.elseif TARGET == 3
operand: .word rom_operand
.else
operand: .word 0
.endif
.balign 4
payload:
.if T32
.thumb
.endif
str r6,[r0]
.rept OPS
.if TARGET == 0
nop
.elseif WIDTH == 2
ldrh r2,[r1]
.else
ldr r2,[r1]
.endif
.endr
ldrh r3,[r0]
strh r7,[r0,#2]
strh r3,[r4,#4]
str r2,[r4,#8]
str r5,[r4]
done: b done
.balign 4
payload_end:
.org 0x600
rom_operand: .word 0xcafe5a31
.section .note.GNU-stack,"",%progbits
