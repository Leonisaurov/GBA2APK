/* Original fixture: mutable allocator header and separately owned bins. */
.syntax unified
.cpu arm7tdmi
.equ HDR,0x03001180
.equ BINS,HDR+8
.equ END,BINS+1032
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    msr cpsr_c,#0x9f
    ldr r0,=main
    bx r0
.ltorg
.thumb
.thumb_func
main:
    ldr r6,=0x02000400
    ldr r5,=HDR
    ldr r0,=0x64face71
    subs r5,#4
    str r0,[r5]
    adds r5,#4
    ldr r4,=END
    str r0,[r4]
header_tuple:
    ldr r1,=header_image
    ldr r2,=HDR
    ldr r4,=BINS
    bl copy_words
after_header_copy:
bins_tuple:
    ldr r1,=bins_image
    ldr r2,=BINS
    ldr r4,=END
    bl copy_words
after_bins_copy:
    ldr r0,[r5]
    str r0,[r6]
    ldr r0,[r5,#4]
    str r0,[r6,#4]
    ldr r0,=0x02044120
    bl begin_heap
    ldr r0,[r5]
    str r0,[r6,#0x44]
    ldr r0,=0x02004120
    bl begin_heap
    ldr r0,=0x02005240
    bl begin_heap
    ldr r0,[r5]
    str r0,[r6,#8]
    ldr r0,=0x0001fffc
    bl should_trim
    movs r7,r0
    ldr r0,=0x00020000
    bl should_trim
    lsls r0,r0,#1
    orrs r0,r7
    str r0,[r6,#12]
    bl reset_threshold
    bl check_bins
    str r0,[r6,#16]
    str r1,[r6,#0x48]
    ldr r0,=HDR-4
    ldr r0,[r0]
    str r0,[r6,#0x3c]
    ldr r0,=END
    ldr r0,[r0]
    str r0,[r6,#0x40]
    ldr r0,=0x7c592ab1
    str r0,[r6,#20]
    movs r0,#0
end:b end

.thumb_func
copy_words:
    subs r3,r4,r2
    beq return_copy
more:
    ldmia r1!,{r0}
    stmia r2!,{r0}
    subs r3,#4
    bne more
return_copy:
    bx lr

.thumb_func
begin_heap:
    ldr r3,=0x02000000
    cmp r0,r3
    blo refuse_heap
    ldr r3,=0x02040000
    cmp r0,r3
    bhs refuse_heap
    movs r3,#7
    tst r0,r3
    bne refuse_heap
    ldr r3,=HDR
    ldr r2,[r3]
    adds r2,#1
    bne refuse_heap
    str r0,[r3]
refuse_heap:
    bx lr

.thumb_func
should_trim:
    ldr r3,=HDR
    ldr r1,[r3,#4]
    cmp r0,r1
    blo no_trim
    movs r0,#1
    bx lr
no_trim:
    movs r0,#0
    bx lr

.thumb_func
reset_threshold:
    ldr r3,=HDR
    movs r1,#128
    lsls r1,r1,#10
    str r1,[r3,#4]
    bx lr

.thumb_func
check_bins:
    push {r4,lr}
    ldr r2,=BINS
    ldmia r2!,{r3,r4}
    orrs r3,r4
    bne bins_wrong
    ldr r3,=BINS
    movs r1,#0
bins_loop:
    ldmia r2!,{r0,r4}
    cmp r0,r3
    bne bins_wrong
    cmp r4,r3
    bne bins_wrong
    adds r3,#8
    adds r1,#2
    lsrs r0,r1,#8
    beq bins_loop
    movs r0,#0
    pop {r4,pc}
bins_wrong:
    movs r0,#1
    movs r1,#0
    pop {r4,pc}
.ltorg
.balign 4
header_image:
.word -1
.word 128 << 10
bins_image:
.word 0,0
.set slot,BINS
.rept 128
.word slot,slot
.set slot,slot+8
.endr
.org 0x40100
