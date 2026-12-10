.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
.macro run physical, canonical
 ldr r8,=\physical
 ldr r3,=\canonical
 bl test_rows
.endm
setup:
 msr cpsr_c,#0xdf
 ldr r7,=0x02003000
 ldr r0,=0x37fa14b9
 str r0,[r7],#4
 run 0x02002000,0x02002000
 run 0x03002000,0x03002000
 run 0x02042000,0x02002000
 run 0x0300a000,0x03002000
 ldr r0,=0xcf28b674
 str r0,[r7]
 mov r0,#0
done: b done
.macro restore
 ldr r0,=0x80ff7f11
 str r0,[r3]
 ldr r0,=0x34aa5612
 str r0,[r3,#4]
 ldr r0,=0xccbbaa99
 str r0,[r3,#8]
 ldr r0,=0x10ffeedd
 str r0,[r3,#12]
 ldr r2,=0xe2d1b4a3
 ldr r6,=0x5827c963
 mov r0,#0xa0000000
 msr cpsr_f,r0
.endm
.macro record result
 str \result,[r7],#4
 mrs r0,cpsr
 str r0,[r7],#4
 .set at,0
 .rept 4
   ldr r0,[r3,#at]
   str r0,[r7],#4
   .set at,at+4
 .endr
.endm
test_rows:
 mov r5,#0
row:
 add r4,r8,r5
 restore
 swp r6,r2,[r4]
 record r6
 restore
 swpb r6,r2,[r4]
 record r6
 restore
 swp r2,r2,[r4]
 record r2
 restore
 swpb r2,r2,[r4]
 record r2
 restore
 swpeq r6,r2,[r4]
 record r6
 restore
 swpbne r6,r2,[r4]
 record r6
 add r5,#1
 cmp r5,#8
 bne row
 bx lr
.ltorg
.org 0x40004
