.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0xc0
boot:
  mov sp,#0x03000000
  add sp,sp,#0x7000
  mov r8,#0x02000000
  mov r0,#0x77
  str r0,[r8]
  str r0,[r8,#12]
  ldr r9,dma3
  ldr r0,first_source
  ldr r2,dest
  ldr r5,control32
  stmia r9,{r0,r2,r5}
  mov r0,#7
  ldr r12,first_entry
  mov lr,pc
  bx r12
  str r0,[r8,#4]
  ldr r9,dma3
  ldr r0,second_source
  ldr r2,dest2
  ldr r5,control16
  stmia r9,{r0,r2,r5}
  mov r0,#9
  ldr r12,second_entry
  mov lr,pc
  bx r12
  str r0,[r8,#8]
  mov r0,#0x2a
  orr r0,r0,#0x05000000
  orr r0,r0,#0x001c0000
  str r0,[r8,#16]
  mov r0,#0
terminal: b terminal
.align 2
dma3: .word 0x040000d4
dest: .word 0x03002000
dest2: .word 0x03002000+(0x100*disjoint)
control32: .word 0x84000008
control16: .word 0x80000010
first_source: .word first_bank
first_entry: .word 0x03002001
.if replace_arm
second_source: .word arm_bank
second_entry: .word 0x03002000+(0x100*disjoint)
.else
second_source: .word second_bank
second_entry: .word 0x03002001+(0x100*disjoint)
.endif
.section .note.GNU-stack,"",%progbits
