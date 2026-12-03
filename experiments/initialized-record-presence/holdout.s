.syntax unified
.cpu arm7tdmi
.arm
.section .boot,"ax"
.global _start
_start: b boot
.space 0xae
.byte 0x96
.org 0xc0
boot:
 mov sp,#0x03000000
 add sp,sp,#0x7000
 ldr r1,=record_begin
 ldr r2,=0x02000110
 mov r3,#12
 adr lr,resume_arm
 ldr r4,=copy_load+1
 bx r4
.global resume_arm
resume_arm:
 mov r4,#0x02000000
 ldr r0,=0xc4a1e953
 str r0,[r4,#0x100]
hang: b hang
.ltorg

.thumb
.balign 4
.global copy_load
copy_load:
 ldmia r1!,{r0}
 stmia r2!,{r0}
 subs r3,#4
 bne copy_load
 bx lr

.balign 4
.global record_begin,record_end
record_begin:
.macro owned name,width,value
.global \name
.type \name,%object
\name:
 .if \width==1
   .byte \value
 .elseif \width==2
   .hword \value
 .elseif \width==4
   .word \value
 .endif
.size \name,.-\name
.endm
owned field_all_ones,4,0xffffffff
owned field_code,1,0xd1
.if PAD == 1
  .balign 2,0
.else
  owned field_flag,1,0
.endif
owned field_count,2,0x7f23
owned field_zero,4,0
record_end:
