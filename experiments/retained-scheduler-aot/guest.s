.syntax unified
.cpu arm7tdmi
.arm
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
 // Negative: a second store writes the same slot, directly or via mirror.
 cmp r2,#2
 bne canonical_write
 ldr r3,=0x02043200
 str r1,[r3]
 b schedule
canonical_write:
 str r1,[r0]
 b schedule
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
.org 0x1000
