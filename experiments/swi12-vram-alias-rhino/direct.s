/* Original synthetic ARM SWI-12 test. Fill canaries using halfword stores.
   Record two 32-bit windows; never rely on a byte store to VRAM. Compare interior mirror and the end of its contiguous segment. */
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
.if variant >= 2
    ldr r5,=0x0601fffc
.else
    ldr r5,=0x06018040
.endif
    ldr r2,=0x66554433
    str r2,[r5]
    ldr r2,=0xbbaa9988
    str r2,[r5,#4]
    ldr r0,=packed
.if variant >= 2
    ldr r1,=0x0601fffe
.else
    ldr r1,=0x06018042
.endif
    swi 0x120000
    ldr r2,[r5]
    str r2,[r4]
    ldr r2,[r5,#4]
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
.if variant == 0 || variant == 2
.word 0x210
.elseif variant == 1 || variant == 3
.word 0x310
.else
.word 0x410
.endif
.byte 0,0xad,0x7b,0x62,0xfa,0xce
.org 0x40100
