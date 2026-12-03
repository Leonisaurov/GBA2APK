.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
 .global _start
_start:
 b init
.space 0xae
.byte 0x96
.org 0xc0
init:
  mov r13, #32512
  orr r13,r13,#50331648
  mov r4, #256
  orr r4,r4,#33554432
  mov r5, #161
  orr r5,r5,#42752
  orr r5,r5,#1835008
  orr r5,r5,#83886080
 str r5,[r4,#-4]
  mov r0, #0
  mov r1, #1
  orr r1,r1,#2147483648
  mov r2, #0
 bl kernel
 str r0,[r4,#0]
  mov r0, #0
  mov r1, #1
  orr r1,r1,#2147483648
  mov r2, #31
 bl kernel
 str r0,[r4,#4]
  mov r0, #1
  mov r1, #1
  orr r1,r1,#2147483648
  mov r2, #1
 bl kernel
 str r0,[r4,#8]
  mov r0, #1
  mov r1, #255
  orr r1,r1,#65280
  orr r1,r1,#16711680
  orr r1,r1,#2130706432
  mov r2, #31
 bl kernel
 str r0,[r4,#12]
  mov r0, #2
  mov r1, #128
  mov r2, #0
 bl kernel
 str r0,[r4,#16]
  mov r0, #2
  mov r1, #127
  mov r2, #0
 bl kernel
 str r0,[r4,#20]
  mov r0, #3
  mov r1, #2147483648
  mov r2, #255
  orr r2,r2,#65280
  orr r2,r2,#16711680
  orr r2,r2,#2130706432
 bl kernel
 str r0,[r4,#24]
  mov r0, #3
  mov r1, #2
  mov r2, #1
 bl kernel
 str r0,[r4,#28]
  mov r0, #17
  mov r1, #120
  orr r1,r1,#22016
  orr r1,r1,#3407872
  orr r1,r1,#301989888
  mov r2, #17
  orr r2,r2,#4352
  orr r2,r2,#1114112
  orr r2,r2,#285212672
 bl kernel
 str r0,[r4,#32]
  mov r5, #170
  orr r5,r5,#1280
  orr r5,r5,#5439488
  orr r5,r5,#2650800128
 str r5,[r4,#36]
done: b done
.section .note.GNU-stack,"",%progbits
