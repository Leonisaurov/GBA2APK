.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
setup: ldr r3,=fixture+1
bx r3
.ltorg
.thumb
fixture:
 ldr r4,=0x02003200
 ldr r1,=worker+1
publication:
 str r1,[r4]
 // Give the prospective write the same byte as the initial callback.
 lsrs r1,#8
window:
 cmp r0,#0
 beq unknown_base
 movs r5,#2
 lsls r5,r5,#8
 adds r5,#4
 lsls r5,r5,#8
 adds r5,#0x32
 lsls r5,r5,#8
 b write_byte
unknown_base:
 ldr r5,[r6]
write_byte:
 strb r1,[r5,#1]
scheduler:
 ldr r1,[r4]
 bx r1
worker:
 movs r2,#8
done:b done
.ltorg
.org 0x1000
