.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start: b entry
.space 0xae
.byte 0x96
.org 0xc0
entry:
 mov r7,#7
 mov r2,#1
 cmp r7,#0
 .if MODE == 3
  beq choose
 .elseif MODE >= 5
  beq fallback
 .else
  beq case_zero
 .endif
 cmp r7,#1
 .if MODE == 3
  beq case_zero
 .elseif MODE >= 5
  beq fallback
 .else
  beq case_one
 .endif
 cmp r7,#2
 .if MODE == 1
  beq load_site
 .elseif MODE == 2
  beq unknown
 .elseif MODE == 3
  beq case_one
 .elseif MODE == 10
  beq second_choose
 .else
  beq fallback
 .endif
 b choose

choose:
 cmp r2,#1
 bhi fallback
 adr r6,table
load_site:
 .if MODE == 4 || MODE == 7
  ldrb r5,[r6,r2]
transfer:
  add pc,pc,r5,lsl #2
 table:
  .byte (case_zero-(transfer+8))/4,(case_one-(transfer+8))/4
  .balign 4
 .else
  ldr pc,[r6,r2,lsl #2]
 table:
  .word case_zero,case_one
 .endif

case_zero:
 mov r0,#41
 b finish
case_one:
 .if MODE == 8
  bx r11
 .else
  mov r0,#77
  .if MODE == 9
   .rept 55
    mov r12,#7
   .endr
  .endif
  .if MODE == 6
   beq load_site
  .endif
  b finish
 .endif
.if MODE == 10
second_choose:
 cmp r2,#1
 bhi fallback
 adr r6,second_table
 ldr pc,[r6,r2,lsl #2]
second_table:
 .word second_case_zero,second_case_one
second_case_zero:
 mov r0,#99
 b finish
second_case_one:
 bx r11
.endif
fallback:
 mov r0,#240
 b finish
unknown:
 bx r11
finish:
 mov r1,#0x02000000
 str r0,[r1]
hang:
 b hang
