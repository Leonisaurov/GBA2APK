.syntax unified
.cpu arm7tdmi
.section .text
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0xc0
boot:
  mov r0, #0x04000000
  str r0, [r0, #0x208]
  ldr r0, =thumb_start+1
  bx r0
.ltorg
.org 0x140
.thumb
thumb_start:
  ldr r1, =arm_blob
  ldr r2, =0x03000400
  ldr r4, =0x03000414
  bl copy_start
.ifdef OBSERVE_R0
  ldr r5, =0x02000700
  str r0, [r5]
.endif
  movs r0, #0
  ldr r1, =0x02000600
  ldr r2, =0x11223344
  str r2, [r1]
  ldr r2, =0x55667788
  str r2, [r1,#4]
  bl late
  ldr r1, =0x02000620
  ldr r2, [r1]
  ldr r3, =0x11223344
  cmp r2,r3
  bne fail
  ldr r2,[r1,#4]
  ldr r3,=0x55667788
  cmp r2,r3
  bne fail
.ifdef OBSERVE_R0
  ldr r1, =0x02000700
  ldr r2, [r1]
  ldr r3, =0xe12fff1e
  cmp r2,r3
  bne fail
.endif
  movs r0,#31
  lsls r0,r0,#5
  b show
fail:
  movs r0,#31
show:
  ldr r1,=0x04000000
  ldr r2,=0x403
  strh r2,[r1]
  ldr r1,=0x06000000
  strh r0,[r1]
1: b 1b
.ltorg
.org 0x200
copy_start:
  subs r3, r4, r2
  movs r0, #3
  adds r3, r3, r0
  bics r3, r0
  beq 2f
1: ldmia r1!, {r0}
  stmia r2!, {r0}
  subs r3, #4
  bne 1b
2: bx lr
.ifdef EARLY
.org 0x600
.else
.org 0x1200
.endif
late:
  push {lr}
  ldr r0, =0x02000620
  ldr r1, =0x02000600
  movs r2, #2
  ldr r3, =0x03000400
.ifdef PREP_SAFE
  lsls r2, r2, #0
.endif
.ifdef PREP_CLOBBER
  lsls r3, r3, #1
.endif
  bl bx_r3
  pop {pc}
bx_r3:
.ifdef BAD_EDGE
  bx r2
.else
  bx r3
.endif
.ltorg
.org 0x1500
.arm
arm_blob:
  subs r2,r2,#1
  ldmcs r1!,{r3}
  stmcs r0!,{r3}
  bhi arm_blob
.ifdef BAD_ARM
  bx r3
.else
  bx lr
.endif
