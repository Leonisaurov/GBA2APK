.syntax unified
.cpu arm7tdmi
.arm
.global _start, load_site, success
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
setup:
 msr cpsr_c,#0xdf
 ldr r7,=0x02003000
 ldr r0,=0x91afd642
 str r0,[r7]
 .if TEST_IO
 ldr r4,=0x04000200
 .else
 ldr r4,=0x02002400
 adr r2,success
 str r2,[r4]
 .endif
 movs r0,#0
 cmp r0,#1-TEST_TAKEN
 .if TEST_RETAINED
 bvs impossible // V is clear, so this edge is never taken by the fixture
 bvc skip_root
impossible:
 b success
skip_root:
 .endif
load_site:
 ldreq pc,[r4],#4
 ldr r0,=0x124a8bdf
 b record
success:
 ldr r0,=0xd32607ac
 b record
record:
 str r0,[r7,#4]
 str r4,[r7,#8]
 mrs r0,cpsr
 str r0,[r7,#12]
 ldr r0,=0xc97b10e3
 str r0,[r7,#16]
 mov r0,#0
done:
 b done
.ltorg
.org 0x40004
