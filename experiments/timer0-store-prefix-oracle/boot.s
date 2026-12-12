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
mov r1,#0x02000000
mov r4,#0x02000000
add r4,r4,#0x300
ldr r5,store_offset
ldr r7,load_offset
ldr r2,store_seed
str r2,[r1,r5]
.if !ALIAS
ldr r2,load_seed
str r2,[r1,r7]
.endif
.ifdef OVERFLOW_WAIT
ldr r6,overflow_boot
.else
mov r6,#0x00800000
.endif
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
ldr r2,store_value
bx r3
.balign 4
entry: .word payload + T32
payload_pointer: .word payload
payload_limit: .word payload_end
waitcnt: .word CFG
.ifdef OVERFLOW_WAIT
overflow_boot: .word (0x00800000 | (OVERFLOW_IRQ << 22) | ((-OVERFLOW_WAIT)&0xffff))
.endif
store_seed: .word 0x81e817ee
load_seed: .word 0xa65d783f
store_value: .word 0x492eca73
store_offset: .word ((STORE_IWRAM << 24) + 0x700)
.if ALIAS
load_offset: .word ((STORE_IWRAM << 24) + 0x700)
.else
load_offset: .word ((LOAD_IWRAM << 24) + 0x710)
.endif
.balign 4
payload:
.if T32
.thumb
.endif
str r6,[r0]
.global timed_begin,timed_end
timed_begin:
.ifdef MIXED
.macro mixed_group
.if MIXED == 1
strh r2,[r1,r5]
nop
ldrh r3,[r1,r7]
str r2,[r1,r5]
nop
ldr r3,[r1,r7]
.else
nop
ldrh r3,[r1,r7]
str r2,[r1,r5]
strh r2,[r1,r5]
nop
ldr r3,[r1,r7]
.endif
.endm
.rept PAIRS
mixed_group
.endr
.else
.rept PAIRS
.if MODE & 1
.if WIDTH == 2
strh r2,[r1,r5]
.else
str r2,[r1,r5]
.endif
.else
nop
.endif
.if MODE & 2
.if WIDTH == 2
ldrh r3,[r1,r7]
.else
ldr r3,[r1,r7]
.endif
.else
nop
.endif
.endr
.endif
.ifdef SAMPLE_CUT
b timed_end
.endif
timed_end:
ldrh r6,[r0]
str r6,[r4,#4]
.if MODE & 2
str r3,[r4,#8]
.endif
.ifdef OVERFLOW_WAIT
.if T32
movs r3,#1
lsls r3,#8
adds r3,#2
ldrh r3,[r0,r3]
.else
add r3,r0,#0x100
ldrh r3,[r3,#2]
.endif
str r3,[r4,#16]
.endif
ldr r5,[r1,r5]
str r5,[r4,#12]
.if T32
movs r6,#0
movs r5,#1
.else
mov r6,#0
mov r5,#1
.endif
strh r6,[r0,#2]
str r5,[r4]
done: b done
.balign 4
payload_end:
.section .note.GNU-stack,"",%progbits
