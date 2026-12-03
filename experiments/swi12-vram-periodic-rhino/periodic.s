/* Original synthetic ARM SWI-12 test. Fill canaries using halfword stores.
   Record two 32-bit windows; never rely on a byte store to VRAM. Compare remote periodic VRAM mirrors without crossing a segment. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    msr cpsr_c,#0x9f
    ldr r4,=0x02000400
.if variant == 0
    ldr r5,=0x06000000
.elseif variant == 1
    ldr r5,=0x06010040
.elseif variant == 2
    ldr r5,=0x06000060
.else
    ldr r5,=0x06017ffc
.endif
    ldr r2,=0x66554433
    str r2,[r5]
    ldr r2,=0xbbaa9988
.if variant == 3
    ldr r6,=0x06000000
    str r2,[r6]
.elseif variant >= 4
    ldr r6,=0x07000000
    str r2,[r6]
.else
    str r2,[r5,#4]
.endif
    ldr r0,=packed
.if variant == 0
    ldr r1,=0x06020000
.elseif variant == 1
    ldr r1,=0x06078042
.elseif variant == 2
    ldr r1,=0x06fe0062
.elseif variant >= 4
    ldr r1,=0x06fffffe
.else
    ldr r1,=0x0603fffe
.endif
    swi 0x120000
    ldr r2,[r5]
    str r2,[r4]
.if variant >= 3
    ldr r2,[r6]
.else
    ldr r2,[r5,#4]
.endif
    str r2,[r4,#4]
    str r0,[r4,#8]
    str r1,[r4,#12]
    ldr r2,=0x7c592ab1
    str r2,[r4,#20]
    mov r2,#0
end: b end
.ltorg
.align 2
packed:
.if variant == 1
.word 0x310
.elseif variant == 5
.word 0x410
.else
.word 0x210
.endif
.byte 0,0xad,0x7b,0x62,0xfa,0xce
.org 0x40100
