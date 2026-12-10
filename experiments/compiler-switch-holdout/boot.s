.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.ifndef case_bias
.set case_bias, 0
.endif
.global _start
_start:
  b body
.space 0xae
.byte 0x96
.org 0xc0
body:
  mov sp, #0x03000000
  add sp, sp, #0x7000
  mov r4, #0x02000000
  mvn r5, #1
again:
  .if case_bias
    add r0, r5, #case_bias
  .else
    mov r0, r5
  .endif
  add r1, r4, #0x100
  bl kernel
  add r2, r5, #2
  str r0, [r4, r2, lsl #2]
  add r5, r5, #1
  cmp r5, #10
  bne again
  mov r2, #0x58000000
  orr r2, r2, #0xb90000
  orr r2, r2, #0x1a00
  orr r2, r2, #0xf6
  str r2, [r4, #0x200]
  mov r2, #0
done:
  b done

.section .note.GNU-stack,"",%progbits
