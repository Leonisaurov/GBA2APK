.syntax unified
.cpu arm7tdmi
.arm
.section .text.start,"ax"
.global _start
_start:
 b reset
 .space 0xbc
reset:
 ldr sp, =0x03007f00
 ldr r8, =0x03000100
 ldr r4, =0x5aa5e712
 str r4, [r8,#-4]
 str r4, [r8,#0]
 str r4, [r8,#8]
 str r4, [r8,#12]
 str r4, [r8,#16]
 .ifdef AUDIT_LITERAL_TUPLE
 ldr r0, tuple_src
 ldr r1, tuple_dst
 ldr r2, tuple_len
 .else
 ldr r0, =__data_rom
 mov r1, r8
 mov r2, #12
 .endif
 bl copy_words
 ldr r0, =__data_rom
 add r1, r8, #8
 mov r2, #0
 bl copy_words
 ldr r0, =__data_rom
 add r1, r8, #12
 mov r2, #7
 bl copy_words
 ldr r0, =__data_rom
 ldmia r0, {r1-r3}
 ldr r5, [r8,#-4]
 cmp r5, r4
 bne fail
 ldr r5, [r8,#0]
 cmp r5, r1
 bne fail
 ldr r5, [r8,#4]
 cmp r5, r2
 bne fail
 ldr r5, [r8,#8]
 cmp r5, r3
 bne fail
 ldr r5, [r8,#12]
 cmp r5, r1
 bne fail
 ldr r5, [r8,#16]
 cmp r5, r4
 bne fail
 ldr r6, =0x03e0
 b paint
fail:
 mov r6, #31
paint:
 ldr r0, =0x04000000
 ldr r1, =0x0403
 strh r1, [r0]
 ldr r0, =0x06000000
 ldr r1, =38400
fill:
 strh r6, [r0], #2
 subs r1, r1, #1
 bne fill
halt: b halt
.global copy_words
copy_words:
 bic r2, r2, #3
 sub r1, r1, #4
 add r2, r0, r2
loop:
 cmp r0, r2
 bxeq lr
 ldr r3, [r0], #4
 str r3, [r1,#4]!
 b loop
.ltorg
.ifdef AUDIT_LITERAL_TUPLE
.align 2
tuple_src: .word __data_rom
tuple_dst: .word 0x03000100
tuple_len: .word 12
.endif

.section .data.fixture,"aw"
.word 0x9e1d2c47, 0xb2015853, 0x124fa6c8
