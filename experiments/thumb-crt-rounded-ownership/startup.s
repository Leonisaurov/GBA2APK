/* Original fixture. Only the R1/R2/R4 ABI and Thumb word-loop idea are
   shared with real startup CRTs; no executable or asset from any game. */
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
    ldr r1,=data_source
    ldr r2,=0x03001140
    ldr r4,=0x03001145
    bl startup_copy
    str r1,[r6,#8]
    str r2,[r6,#12]
    ldr r2,=0x03001140
    ldr r0,[r2]
    str r0,[r6]
    ldr r0,[r2,#4]
    str r0,[r6,#4]

    ldr r1,=code_source
    ldr r2,=0x03001580
    ldr r4,=0x03001584
    bl startup_copy
    str r2,[r6,#16]
    ldr r3,=0x03001581
    bl call_ram
    str r0,[r6,#0x3c]
    ldr r1,=0x7c592ab1
    str r1,[r6,#20]
    movs r1,#0
end:
    b end
.thumb_func
call_ram:
    bx r3
.thumb_func
startup_copy:
    subs r3,r4,r2
    adds r3,#3
    movs r0,#3
    bics r3,r0
    beq copy_return
copy_one:
    ldmia r1!,{r0}
    stmia r2!,{r0}
    subs r3,#4
    bne copy_one
copy_return:
    bx lr
.ltorg
.balign 4
data_source:
.word 0x29af6c51,0xe4a17b35
code_source:
    movs r0,#0x6d
    bx lr
.org 0x40100
