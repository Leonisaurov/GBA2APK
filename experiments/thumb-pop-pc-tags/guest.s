.syntax unified
.cpu arm7tdmi
.arm
.global _start, pop_dest, pop_pc
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
setup:
 msr cpsr_c,#0xdf
 mov r0,#0x30000000
 msr cpsr_f,r0
 ldr sp,=0x03002010
 ldr r4,=0x03002000
 ldr r2,=0x837154bc
 str r2,[r4]
 ldr r2,=0x14a6e53c
 str r2,[r4,#16]
 ldr r7,=0x02003000
 ldr r0,=0x463a9bf1
 str r0,[r7]
 ldr r1,=0x721fb85a
 ldr r3,=0x28c39d67
 ldr r6,=arm_done
 ldr lr,=pop_dest+tagged
 ldr r2,=th_entry+1
 bx r2
arm_done:
 mrs r0,cpsr
 str r0,[r7,#48]
 ldr r0,=0xd5c6841e
 str r0,[r7,#52]
 mov r0,#0
done:b done
.ltorg
.thumb
.align 2
th_entry:
 // A valid static target, but cannot run in this test: incoming N=0.
 bmi pop_dest
 push {r1,r3,lr}
 mov r5,sp
 str r5,[r7,#4]
 ldr r0,[sp,#0]
 str r0,[r7,#8]
 ldr r0,[sp,#4]
 str r0,[r7,#12]
 ldr r0,[sp,#8]
 str r0,[r7,#16]
 ldr r1,=0xffffffee
 ldr r3,=0x00000044
 pop {r1,r3,pc}
 b failed
.align 2
 nop
pop_dest:
 bmi failed
 beq failed
 bcc failed
 bvc failed
 mov r5,sp
 str r5,[r7,#20]
 str r1,[r7,#24]
 str r3,[r7,#28]
pop_pc:
 mov r5,pc
 str r5,[r7,#32]
 ldr r0,[r4]
 str r0,[r7,#36]
 ldr r0,[r4,#16]
 str r0,[r7,#40]
 ldr r0,=0x8ad7c63e
 str r0,[r7,#44]
 bx r6
failed:b failed
.align 2
.ltorg
.org 0x40004
