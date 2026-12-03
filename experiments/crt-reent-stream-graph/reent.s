/* Original graph fixture, not a copy of any C library or game.
   Getter, errno, standard stream links and flags have separate evidence. */
.syntax unified
.cpu arm7tdmi
.equ D,0x03001280
.equ C,D+8
.equ STREAMS,0x03001700
.equ STRIDE,120
.equ STREAMEND,STREAMS+3*STRIDE
.arm
.global _start
_start:b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    msr cpsr_c,#0x9f
    ldr r0,=main
    bx r0
.ltorg
.thumb
.thumb_func
main:
    ldr r6,=0x02000400
    ldr r4,=STREAMS
    ldr r3,=0x73428167
    strh r3,[r4,#12]
    ldr r4,=STREAMEND
    str r3,[r4]
clear_tuple:
    ldr r2,=STREAMS
    ldr r4,=STREAMEND
    bl clear_cells
copy_tuple:
    ldr r1,=initialized
    ldr r2,=D
    ldr r4,=D+28
    bl copy_words
    bl get_ctx
    str r0,[r6]
    ldr r1,[r0]
    str r1,[r6,#4]
    movs r1,#0x19
    str r1,[r0]
context_readback:
    bl independent_ctx
    str r0,[r6,#8]
    movs r4,#0
    bl check_stream
    str r0,[r6,#12]
    bl configure_streams
    movs r4,#0
    bl check_stream
    str r0,[r6,#16]
    movs r4,#1
    bl check_stream
    str r0,[r6,#0x3c]
    movs r4,#2
    bl check_stream
    str r0,[r6,#0x40]
    ldr r1,=STREAMEND
    ldr r0,[r1]
    str r0,[r6,#0x44]
    ldr r1,=D+4
    ldr r0,[r1]
    str r0,[r6,#0x48]
    ldr r0,=0x7c592ab1
    str r0,[r6,#20]
    movs r0,#0
stop:b stop

.thumb_func
clear_cells:
    movs r0,#0
clear_loop:
    stmia r2!,{r0}
    cmp r2,r4
    bne clear_loop
    bx lr
.thumb_func
copy_words:
    ldmia r1!,{r0}
    stmia r2!,{r0}
    cmp r2,r4
    bne copy_words
    bx lr
.thumb_func
get_ctx:
    ldr r3,=D
    ldr r0,[r3]
    bx lr

.thumb_func
independent_ctx:
    ldr r3,=C
    ldr r0,[r3]
    bx lr

.thumb_func
configure_streams:
    ldr r2,=STREAMS
    movs r1,#0
configure_loop:
    movs r3,#4
    cmp r1,#0
    beq configure_put
    movs r3,#8
configure_put:
    strh r3,[r2,#12]
    strh r1,[r2,#14]
    adds r2,#STRIDE
    adds r1,#1
    cmp r1,#3
    bne configure_loop
    bx lr

.thumb_func
check_stream:
    push {lr}
    cmp r4,#2
    bhi invalid
    bl get_ctx
    lsls r1,r4,#2
    adds r1,#4
    ldr r2,[r0,r1]
    ldrh r1,[r2,#14]
    cmp r1,r4
    bne invalid
    ldrh r0,[r2,#12]
    cmp r4,#0
    bne output_flags
    cmp r0,#4
    bne invalid
    b checked
output_flags:
    cmp r0,#8
    bne invalid
checked:
    pop {r1}
    bx r1
invalid:
    movs r0,#0
    b checked
.ltorg
.balign 4
initialized:
.word C,0x54bc7831
.word 0,STREAMS,STREAMS+STRIDE,STREAMS+2*STRIDE
.word 0x222b6179
.org 0x40100
