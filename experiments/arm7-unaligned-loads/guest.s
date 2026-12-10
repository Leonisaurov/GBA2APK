.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
.macro put a,v
 ldr r0,=\a
 ldr r1,=\v
 str r1,[r0]
.endm
setup:
 put 0x02002000,0x80ff7f11
 put 0x02002004,0x34aa5612
 put 0x03002000,0x80ff7f11
 put 0x03002004,0x34aa5612
 ldr r7,=0x02003000
 ldr r1,=0xa529f318
 str r1,[r7],#4
 .macro armrows base
 ldr r4,=\base
 .set offset,0
 .rept 8
   ldrb r6,[r4,#offset]
   str r6,[r7],#4
   ldrsb r6,[r4,#offset]
   str r6,[r7],#4
   ldrh r6,[r4,#offset]
   str r6,[r7],#4
   ldrsh r6,[r4,#offset]
   str r6,[r7],#4
   ldr r6,[r4,#offset]
   str r6,[r7],#4
   .set offset,offset+1
 .endr
 .endm
 armrows 0x02002000
 armrows 0x03002000
 armrows 0x02042000
 armrows 0x0300a000
 ldr r0,=thumb_entry+1
 bx r0
.ltorg
.thumb
.macro save
 str r6,[r7]
 adds r7,#4
.endm
.macro thumbrows base
 ldr r4,=\base
 .set offset,0
 .rept 8
   movs r5,#offset
   ldrb r6,[r4,r5]
   save
   ldrsb r6,[r4,r5]
   save
   ldrh r6,[r4,r5]
   save
   ldrsh r6,[r4,r5]
   save
   ldr r6,[r4,r5]
   save
   .set offset,offset+1
 .endr
.endm
thumb_entry:
 thumbrows 0x02002000
 thumbrows 0x03002000
 b next_pair
.align 2
.ltorg
next_pair:
 thumbrows 0x02042000
 thumbrows 0x0300a000
 ldr r6,=0x4fb17ad3
 str r6,[r7]
 movs r6,#0
done:
 b done
.align 2
.ltorg
.org 0x40004
