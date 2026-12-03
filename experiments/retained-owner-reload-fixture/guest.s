.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start: b boot
.space 0xae
.byte 0x96
.org 0xc0
boot:
ldr sp,=0x03007000
ldr r3,=driver
bx r3
.ltorg
.space CODE_PAD

.thumb
.thumb_func
driver:
ldr r4,=OWNER
adds r0,r4,#0
bl creator
adds r0,r4,#0
bl writer
bl scheduler
halt: b halt
.ltorg

.thumb_func
creator:
ldr r1,=ARENA
movs r2,#INDEX
movs r3,#STRIDE
muls r2,r3
adds r1,r1,r2
str r1,[r0,#OWNER_PTR]
movs r2,#1
strb r2,[r1,#ACTIVE]
bx lr
.ltorg

.thumb_func
writer:
push {r4,lr}
adds r4,r0,#0
bl helper
.if NEG == 1
ldr r4,=OWNER+64  @ different owner, same ABI offset
.endif
ldr r0,[r4,#OWNER_PTR]
ldr r1,=callback
.if NEG == 3
str r1,[r0,#SLOT+4] @ same raw Thumb word, wrong field
.else
str r1,[r0,#SLOT]
.endif
pop {r4}
pop {r0}
bx r0
.ltorg

.thumb_func
helper:
.if NEG == 2
ldr r1,[r0,#OWNER_PTR]
str r1,[r0,#OWNER_PTR]  @ same-value rewrite of the owner field
.else
movs r1,#7
str r1,[r0,#OTHER]
.endif
bx lr

.thumb_func
scheduler:
movs r0,#INDEX
cmp r0,#COUNT
bcs halt
ldr r1,=ARENA
movs r2,#STRIDE
muls r0,r2
adds r0,r0,r1
ldrb r1,[r0,#ACTIVE]
cmp r1,#1
bne halt
ldr r1,[r0,#SLOT]
bx r1
.ltorg

.thumb_func
callback:
ldr r0,=0x02000100
movs r1,#MARK
str r1,[r0]
bx lr
.ltorg
.section .note.GNU-stack,"",%progbits
