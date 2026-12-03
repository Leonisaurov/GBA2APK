.syntax unified
.cpu arm7tdmi
.thumb
.section .text,"ax"
.equ LOG,0x02000100
.equ TABLE,0x03001000
.global run_init
.thumb_func
run_init:
push {r4,r5,r6,lr}
ldr r0,=LOG
movs r1,#1
str r1,[r0]
movs r1,#0
str r1,[r0,#4]
str r1,[r0,#8]
str r1,[r0,#12]
ldr r5,=TABLE
ldr r1,=first
str r1,[r5,#0]
ldr r1,=ordinary
str r1,[r5,#4]
ldr r1,=poison
str r1,[r5,#8]
ldr r6,=TABLE+8
cmp r6,r5
beq complete
movs r4,#0
subs r6,r6,r5
asrs r6,r6,#2
loop:
ldmia r5!,{r3}
adds r4,#1
bl veneer
cmp r6,r4
bhi loop
complete:
ldr r0,=LOG
str r4,[r0,#4]
str r5,[r0,#8]
pop {r4,r5,r6}
pop {r0}
bx r0
.thumb_func
veneer: bx r3
.ltorg
.thumb_func
first:
ldr r0,=LOG
ldr r1,[r0]
lsls r1,r1,#4
adds r1,#2
str r1,[r0]
.if MUTATE_SLOT
ldr r2,=TABLE
ldr r3,=replacement
str r3,[r2,#4]
.endif
bx lr
.ltorg
.macro leaf name,digit
.thumb_func
\name:
ldr r0,=LOG
ldr r1,[r0]
lsls r1,r1,#4
adds r1,#\digit
str r1,[r0]
bx lr
.ltorg
.endm
leaf ordinary,7
leaf replacement,9
leaf poison,15
.section .note.GNU-stack,"",%progbits
