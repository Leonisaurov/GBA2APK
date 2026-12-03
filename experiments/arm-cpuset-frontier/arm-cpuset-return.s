.syntax unified
.cpu arm7tdmi
.arm
.section .text
.global _start, boot, continuation, thumb_entry, useful
_start:
 b boot
.space 0xae
.byte 0x96
.org 0xc0
boot:
 mov r1,#0x02000000
 orr r1,r1,#0x100
 .ifdef FALSE
  mov r0,#0
  mov r2,#0x80000000
 .else
  mov r0,#0x02000000
  mov r2,#0x04000000
  orr r2,r2,#4
  mov r3,#0xaa
  str r3,[r0]
  mov r3,#0xbb
  str r3,[r0,#4]
  mov r3,#0xcc
  str r3,[r0,#8]
  .ifndef HOLE
   mov r3,#0xdd
   str r3,[r0,#12]
  .endif
 .endif
 cmp r0,#0
 .ifdef RESET
  svcne #0
 .else
  svcne #0xb0000
 .endif
continuation:
 ldr r12,[pc]
 bx r12
 .word thumb_entry+1
.thumb
thumb_entry:
 cmp r7,r7
 bne deep_0
 b useful
useful:
 movs r3,#99
 str r3,[r1,#32]
 b .
.macro step i
deep_\i:
 b deep_\i+2
.endm
.irp i,0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29
 step \i
.endr
 b .
