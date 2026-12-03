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
ldr r4,=0x02003000
movs r3,#4
word_store: str r0,[r4,#12]
byte_load: ldrb r1,[r4,#3]
word_reg_load: ldr r4,[r4,r3]
byte_reg_store: strb r2,[r4,r3]
half_unknown: ldrh r2,[r4,#0]
high_unknown: mov r8,r2
stack_unknown: ldr r2,[sp,#4]
multiple_unknown: stmia r4!,{r0,r1}
done: b done
.ltorg
.org 0x1000
