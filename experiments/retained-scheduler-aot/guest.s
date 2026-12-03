.syntax unified
.cpu arm7tdmi
.arm
.ifndef irq_test
.equ irq_test,0
.endif
.ifndef dma_test
.equ dma_test,0
.endif
.ifndef stmia_test
.equ stmia_test,0
.endif
.global _start, publisher, separator, schedule, worker, finish
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
setup:
 msr cpsr_c,#0xdf
 ldr r4,=0x02003100
 ldr r0,=0x02003200
 str r0,[r4,#4]
 mov r2,#7
 str r2,[r0,#4]
 .if irq_test
 // Independent false edge retains the ARM IRQ handler in the empty profile.
 cmp r2,r2
 bvs irq_handler
 ldr r1,=0x03007ffc
 ldr r2,=irq_handler
 str r2,[r1]
 ldr r1,=0x04000200
 mov r2,#8
 strh r2,[r1]
 mov r2,#1
 strh r2,[r1,#8]
 msr cpsr_c,#0x1f
 .endif
 ldr r3,=publisher+1
 bx r3
.ltorg
.thumb
.align 2
publisher:
 ldr r1,=worker+1
 str r1,[r0]
 b separator
separator:
 ldr r2,=0x35a76c82
 str r2,[r4,#8]
 ldr r2,[r4]
 cmp r2,#0
 beq schedule
 .if irq_test
 ldr r3,=0x04000100
 ldr r2,=0x00c0fff0
 str r2,[r3]
 b irq_wait
irq_wait:
 ldr r2,[r4,#16]
 cmp r2,#0
 beq irq_wait
 b schedule
 .elseif dma_test
 // r2 is the fixture selector read from owner[0]. Arm a one-shot
 // HBlank DMA3; no IRQ bit and no CPU store at its RAM destination.
 ldr r3,=0x02003300
 str r1,[r3]
 ldr r5,=0x040000d4
 str r3,[r5]
 ldr r3,=0x02043208
 cmp r2,#2
 bne dma_arm
 subs r3,#8
dma_arm:
 str r3,[r5,#4]
 ldr r3,=0xa4000001
 str r3,[r5,#8]
dma_wait:
 ldrh r3,[r5,#10]
 lsrs r3,#15
 bne dma_wait
 b schedule
 .else
 // Negative: a second store writes the same slot, directly or via mirror.
 cmp r2,#2
 bne canonical_write
 ldr r3,=0x02043200
 .if stmia_test
 movs r2,#7
 stmia r3!,{r1,r2}
 .else
 str r1,[r3]
 .endif
 b schedule
canonical_write:
 .if stmia_test
 adds r3,r0,#0
 movs r2,#7
 stmia r3!,{r1,r2}
 .else
 str r1,[r0]
 .endif
 b schedule
 .endif
schedule:
 ldr r0,[r4,#4]
 ldr r1,[r0]
 ldr r2,=finish+1
 mov lr,r2
 bx r1
worker:
 ldr r2,[r0,#4]
 adds r2,#1
 str r2,[r0,#4]
 bx lr
finish:
 ldr r2,=0xc451b62d
 str r2,[r4,#12]
done:b done
.align 2
.ltorg
.if irq_test
.arm
.align 2
irq_handler:
 ldr r1,=0x04000102
 mov r2,#0
 strh r2,[r1]
 ldr r1,=0x04000202
 mov r2,#8
 strh r2,[r1]
 ldr r1,[r4]
 cmp r1,#2
 ldreq r2,=0x02043200
 ldreq r3,[r2]
 streq r3,[r2]
 ldr r2,=0xe74a321b
 str r2,[r4,#16]
 bx lr
.ltorg
.endif
.org 0x1000
