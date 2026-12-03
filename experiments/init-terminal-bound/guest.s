.syntax unified
.cpu arm7tdmi
.thumb
.section .text,"ax"
.macro leaf name,val
.thumb_func
\name:
ldr r0,=0x02000100
ldr r1,[r0]
lsls r1,r1,#4
adds r1,#\val
str r1,[r0]
bx lr
.ltorg
.endm
leaf pre_a,2
leaf pre_b,7
leaf init_a,3
leaf init_b,9
leaf poison,15
.thumb_func
terminal:
ldr r0,=0x02000100
ldr r1,[r0]
lsls r1,r1,#4
adds r1,#5
str r1,[r0]
1: b 1b
.ltorg

.global run_init
.thumb_func
run_init:
push {r4,r5,r6,lr}
ldr r4,=0x02000100
movs r0,#1
str r0,[r4]
movs r0,#0
str r0,[r4,#4]
str r0,[r4,#8]
str r0,[r4,#12]

ldr r5,=pre_end
ldr r6,=pre_begin
2: cmp r6,r5
bcs 3f
ldmia r6!,{r0}
bl veneer
b 2b
3: ldr r0,[r4]
str r0,[r4,#4]

ldr r5,=init_end
ldr r6,=init_begin
4: cmp r6,r5
bcs 5f
ldmia r6!,{r0}
bl veneer
b 4b
5: ldr r0,[r4]
str r0,[r4,#8]
pop {r4,r5,r6}
pop {r0}
bx r0
.thumb_func
veneer: bx r0
.ltorg

.section .callbacks,"a"
.balign 4
pre_begin: .word pre_a,pre_b
pre_end: .word poison
.space 20
init_begin: .word init_a
.if TERMINAL_CALLBACK
.word terminal
.else
.word init_b
.endif
init_end: .word poison
.section .note.GNU-stack,"",%progbits
