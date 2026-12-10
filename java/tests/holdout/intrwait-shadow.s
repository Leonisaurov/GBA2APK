/* Independent SWI04 test: no enabled IRQ or callback can publish a flag. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    msr cpsr_c,#0x1f
    ldr r7,results
    ldr r4,irq
    ldr r5,dispstat
    ldr r6,biosif
    mov r0,#0
    strh r0,[r4]         /* IE = 0 */
    strh r0,[r4,#8]      /* IME = 0 */
    strh r0,[r6]
    mov r0,#1
    strh r0,[r4,#2]      /* acknowledge any old VBlank IF */
.if hardware_only
    mov r0,#8
    strh r0,[r5]         /* let the PPU publish hardware IF */
poll_if:
    ldrh r0,[r4,#2]
    tst r0,#1
    beq poll_if
.else
    mov r0,#0
    strh r0,[r5]         /* suppress hardware VBlank IF */
    mov r0,#1
    strh r0,[r6]         /* publish only the BIOS shadow */
.endif
    ldrh r0,[r6]
    str r0,[r7]
    ldrh r0,[r4,#2]
    str r0,[r7,#4]
    ldrh r0,[r4]
    str r0,[r7,#8]
    /* Common snapshot helper locates the record by this unique word;
       build it in instructions so the ROM contains no duplicate. */
    mov r0,#0x7c000000
    orr r0,r0,#0x00590000
    orr r0,r0,#0x00002a00
    orr r0,r0,#0x000000b1
    str r0,[r7,#20]
    mov r0,#0            /* retain existing BIOS flags until matched */
    mov r1,#1
    swi 0x040000
    ldrh r0,[r6]
    str r0,[r7,#16]
    ldrh r0,[r4,#2]
    str r0,[r7,#0x3c]
    mov r0,#0x46
    str r0,[r7,#12]      /* return canary; stays zero while waiting */
done: b done
.align 2
results:  .word 0x02000600
irq:      .word 0x04000200
dispstat: .word 0x04000004
biosif:   .word 0x03007ff8
.org 0x300
