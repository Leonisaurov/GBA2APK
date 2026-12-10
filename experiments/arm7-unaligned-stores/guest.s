.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
.macro arm_begin addr,canonical
 ldr r4,=\addr
 ldr r3,=\canonical
 bl arm_rows
.endm
setup:
 ldr r7,=0x02003000
 ldr r0,=0x2495fc9a
 str r0,[r7],#4
 arm_begin 0x02002000,0x02002000
 arm_begin 0x03002000,0x03002000
 arm_begin 0x02042000,0x02002000
 arm_begin 0x0300a000,0x03002000
 ldr r0,=thumb_entry+1
 bx r0
.macro arm_seed
 ldr r0,=0x44332211
 str r0,[r3]
 ldr r0,=0x88776655
 str r0,[r3,#4]
 ldr r0,=0xccbbaa99
 str r0,[r3,#8]
 ldr r0,=0x10ffeedd
 str r0,[r3,#12]
.endm
.macro arm_record
 .set off,0
 .rept 4
   ldr r0,[r3,#off]
   str r0,[r7],#4
   .set off,off+4
 .endr
.endm
arm_rows:
 mov r5,#0
 ldr r6,=0xe2d1b4a3
arm_row:
 arm_seed
 strh r6,[r4,r5]
 arm_record
 arm_seed
 str r6,[r4,r5]
 arm_record
 add r5,#1
 cmp r5,#8
 bne arm_row
 bx lr
.ltorg
.thumb
.macro thumb_begin addr,canonical
 ldr r4,=\addr
 ldr r3,=\canonical
 bl thumb_rows
.endm
thumb_entry:
 thumb_begin 0x02002000,0x02002000
 thumb_begin 0x03002000,0x03002000
 thumb_begin 0x02042000,0x02002000
 thumb_begin 0x0300a000,0x03002000
 ldr r0,=0x7d94a6be
 str r0,[r7]
 movs r0,#0
thumb_done:
 b thumb_done
.macro thumb_seed
 ldr r0,=0x44332211
 str r0,[r3]
 ldr r0,=0x88776655
 str r0,[r3,#4]
 ldr r0,=0xccbbaa99
 str r0,[r3,#8]
 ldr r0,=0x10ffeedd
 str r0,[r3,#12]
.endm
.macro thumb_record
 .set off,0
 .rept 4
   ldr r0,[r3,#off]
   str r0,[r7]
   adds r7,#4
   .set off,off+4
 .endr
.endm
thumb_rows:
 movs r5,#0
 ldr r6,=0xe2d1b4a3
thumb_row:
 thumb_seed
 strh r6,[r4,r5]
 thumb_record
 thumb_seed
 str r6,[r4,r5]
 thumb_record
 adds r5,#1
 cmp r5,#8
 bne thumb_row
 bx lr
.align 2
.ltorg
.org 0x40004
