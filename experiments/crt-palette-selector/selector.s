/* Original guest. One CRT-owned mutable selector, ROM color table is
   independent and cannot license adjacent RAM words. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot_arm
.org 0xb2
.byte 0x96
.org 0x200
boot_arm:
    msr cpsr_c,#0x9f
    ldr r0,=boot_thumb
    bx r0
.ltorg
.thumb
.thumb_func
boot_thumb:
    ldr r6,=0x02000400
    ldr r5,=0x05000000
    ldr r0,=0x2abd
    strh r0,[r5,#2]

crt_tuple:
    ldr r1,=initial
    ldr r2,=0x03001560
    ldr r4,=0x03001564
    bl copy_one
    ldr r2,=0x03001560
    ldr r4,=0xe7654abc
    str r4,[r2,#4]

    bl apply_selector
    ldrh r0,[r5,#0]
    str r0,[r6,#0]
    movs r0,#2
    bl skin_writer
    ldrh r0,[r5,#0]
    str r0,[r6,#4]
    movs r0,#3
    bl skin_writer
    ldrh r0,[r5,#0]
    str r0,[r6,#8]
    ldr r2,=0x03001560
    ldr r0,[r2]
    str r0,[r6,#12]
    bl title_writer
    ldrh r0,[r5,#0]
    str r0,[r6,#16]
    ldrh r0,[r5,#2]
    str r0,[r6,#0x3c]
    ldr r2,=0x03001560
    ldr r0,[r2,#4]
    str r0,[r6,#0x40]
    ldr r0,=0x7c592ab1
    str r0,[r6,#20]
    movs r0,#0
end:
    b end

.thumb_func
copy_one:
    subs r3,r4,r2
    adds r3,#3
    movs r0,#3
    bics r3,r0
    beq copy_end
copy_loop:
    ldmia r1!,{r0}
    stmia r2!,{r0}
    subs r3,#4
    bne copy_loop
copy_end:
    bx lr

.thumb_func
title_writer:
    ldr r2,=0x03001560
    movs r0,#1
    negs r0,r0
    str r0,[r2]
    b apply_selector

.thumb_func
skin_writer:
    cmp r0,#2
    bhi skin_denied
    ldr r2,=0x03001560
    str r0,[r2]
    b apply_selector
skin_denied:
    bx lr

.thumb_func
apply_selector:
    ldr r2,=0x03001560
    ldr r0,[r2]
    adds r1,r0,#1
    beq palette_title
    cmp r0,#2
    bhi palette_denied
    lsls r0,r0,#1
    ldr r2,=skin_colors
    ldrh r0,[r2,r0]
    b palette_write
palette_title:
    ldr r0,=0x075e
palette_write:
    ldr r2,=0x05000000
    strh r0,[r2]
palette_denied:
    bx lr
.ltorg
.balign 4
initial:
.word -1
.word 0xe6655abb
skin_colors:
.hword 0x321f,0x6abc,0x19d2
.org 0x40100
