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
pc_unknown: ldr r4,=0x02003001
movs r3,#1
load_imm: ldrh r0,[r4,#6]
store_imm: strh r1,[r4,#10]
load_reg: ldrh r2,[r4,r3]
store_reg: strh r1,[r4,r3]
signed_reg: ldrsh r4,[r4,r3]
sp_unknown: str r0,[sp,#4]
done:b done
.ltorg
.org 0x1000
