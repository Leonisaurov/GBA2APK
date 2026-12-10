/* Original keypad fixture: eight-byte record, paired delay/counter store. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start:b arm_entry
.org 0xb2
.byte 0x96
.org 0x200
arm_entry:
    msr cpsr_c,#0x9f
    ldr r0,=entry
    bx r0
.ltorg
.thumb
.thumb_func
entry:
    ldr r5,=0x03001960
    ldr r6,=0x02000400
    ldr r0,=0x621be4a1
    str r0,[r5,#8]
copy_tuple:
    ldr r1,=initial
    movs r2,r5
    adds r4,r5,#1
    adds r4,#7
    bl copy_record
after_copy:
    ldr r0,[r5]
    str r0,[r6]
    ldr r0,[r5,#4]
    str r0,[r6,#4]
    ldr r0,=0x0424
    bl set_mask
    ldr r0,=0x0101
    ldr r1,=0x0102
    bl set_delays
    ldr r0,[r5,#4]
    str r0,[r6,#8]
    bl sample
    ldr r0,[r5,#4]
    str r0,[r6,#12]
    ldr r0,[r5]
    str r0,[r6,#16]
    ldr r0,[r5,#8]
    str r0,[r6,#0x3c]
    ldr r0,=0x7c592ab1
    str r0,[r6,#20]
    movs r0,#0
stop:b stop
.thumb_func
copy_record:
    subs r3,r4,r2
again:
    ldmia r1!,{r0}
    stmia r2!,{r0}
    subs r3,#4
    bne again
    bx lr
.thumb_func
get_repeat:
    ldr r3,=0x03001960
    ldrh r3,[r3]
    ands r0,r3
    bx lr
.thumb_func
set_mask:
    ldr r3,=0x03001960
    lsls r0,r0,#22
    lsrs r0,r0,#22
    strh r0,[r3,#2]
    bx lr
.thumb_func
set_delays:
    lsls r0,r0,#24
    ldr r3,=0x03001960
    lsrs r2,r0,#16
    lsrs r0,r0,#24
    orrs r0,r2
    strb r1,[r3,#6]
    strh r0,[r3,#4]
    bx lr
.thumb_func
sample:
    push {r4,lr}
    ldr r2,=0x03001b20
    ldrh r1,[r2]
    ldr r3,=0x04000130
    strh r1,[r2,#2]
    ldrh r3,[r3]
    mvns r3,r3
    movs r0,#0
    lsls r3,r3,#22
    lsrs r3,r3,#22
    strh r3,[r2]
    ldr r2,=0x03001960
    strh r0,[r2]
    ldrb r0,[r2,#5]
    cmp r0,#0
    beq finish
    ldrh r4,[r2,#2]
    eors r1,r3
    tst r1,r4
    bne changed
    ldrb r1,[r2,#4]
    subs r1,#1
    lsls r1,r1,#24
    lsrs r1,r1,#24
    strb r1,[r2,#4]
    bne finish
    ldrb r1,[r2,#6]
    strb r1,[r2,#4]
    movs r1,r4
    ands r1,r3
    strh r1,[r2]
finish:
    pop {r4}
    pop {r0}
    bx r0
changed:
    strh r3,[r2]
    strb r0,[r2,#4]
    b finish
.ltorg
.balign 4
initial:
.hword 0,0x3ff
.byte 60,60,30,0
.org 0x40100
