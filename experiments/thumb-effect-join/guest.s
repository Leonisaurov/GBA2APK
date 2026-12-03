.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b entry
.org 0xb2
.byte 0x96
.org 0x200
entry: ldr r3,=fixture+1
bx r3
.ltorg
.thumb
fixture:
 cmp r0,#0
 beq right
left:
 movs r4,#16
 b join
right:
 movs r4,#32
 .if dynamic
 bx r2
 .else
 b join
 .endif
join:
 str r1,[r4,#12]
done: b done
.ltorg
.org 0x1000
