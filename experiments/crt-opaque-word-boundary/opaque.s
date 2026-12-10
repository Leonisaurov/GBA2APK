/* Original three-word copy. The middle word is opaque to the design;
   attached JVM is only the reference witness for the scheduler edge. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start:b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    msr cpsr_c,#0x9f
    ldr r0,=entry
    bx r0
.ltorg
.thumb
.thumb_func
entry:
    ldr r1,=payload
    ldr r2,=0x03000a60
    ldr r4,=0x03000a6c
    bl copy_start
    ldr r3,=0x02000400
    str r0,[r3]
    ldr r0,=0x41fea25e
    str r0,[r3,#4]
stop:b stop

.thumb_func
copy_start:
    subs r3,r4,r2
    beq copied
copy_loop:
    ldmia r1!,{r0}
    stmia r2!,{r0}
    subs r3,#4
    bne copy_loop
copied:
    bx lr
.ltorg
.balign 4
payload:
.word 0x6ce83291,0x9d1276a4,0x127bf4a3
.org 0x40100
