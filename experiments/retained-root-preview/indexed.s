.syntax unified
.cpu arm7tdmi
.arm
.global _start, worker
.ifndef layout
.equ layout,0
.endif
.ifndef neighbor
.equ neighbor,0
.endif
.if layout
.equ arena,0x03001480
.equ parent,0x03001200
.equ index,3
.equ stride,36
.equ field,24
.equ active,29
.equ count,7
.else
.equ arena,0x02002480
.equ parent,0x02002200
.equ index,2
.equ stride,20
.equ field,8
.equ active,17
.equ count,6
.endif
_start:b setup
.org 0xb2
.byte 0x96
.if layout
.org 0x240
.else
.org 0x200
.endif
setup:
 msr cpsr_c,#0xdf
 ldr r4,parent_literal
 ldr r0,row_literal
 str r0,[r4,#4]
 mov r3,#1
 strb r3,[r0,#active]
 ldr r3,publisher_literal
 bx r3
parent_literal:.word parent
row_literal:.word arena+index*stride
publisher_literal:.word publisher+1
.thumb
.align 2
publisher:
 ldr r1,target_literal
 str r1,[r0,#field+neighbor*4]
 b scheduler
.align 2
target_literal:.word worker+1
scheduler:
 ldr r2,index_literal
 cmp r2,#count
 bhs bad
 ldr r3,stride_literal
 muls r2,r3
 ldr r0,arena_literal
 adds r0,r0,r2
 ldrb r3,[r0,#active]
 cmp r3,#1
 bne bad
 ldr r1,[r0,#field]
 ldr r3,resume_literal
 mov lr,r3
 bx r1
bad:b bad
resume:b resume
worker:bx lr
.align 2
index_literal:.word index
stride_literal:.word stride
arena_literal:.word arena
resume_literal:.word resume+1
.org 0x600
