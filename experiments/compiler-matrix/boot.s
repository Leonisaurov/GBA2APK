.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start:
  b body
.space 0xae
.byte 0x96
.org 0xc0
body:
  mov sp, #0x03000000
  add sp, sp, #0x7000
  mov r0, #0x02000000
  add r1, r0, #0x100
  mov r2, #17
  str r2, [r0]
  mov r2, #47
  str r2, [r0, #4]
  mov r2, #105
  str r2, [r0, #8]
  mvn r2, #31
  str r2, [r0, #12]
  bl kernel
  mov r1, #0x02000000
  str r0, [r1, #0x200]
  mov r2, #0x07000000
  orr r2, r2, #0x004a0000
  orr r2, r2, #0x00005100
  orr r2, r2, #0x0000006d
  str r2, [r1, #0x204]
  mov r2, #0
done:
  b done

.section .note.GNU-stack,"",%progbits
