.code 16
movs r1,#24
movs r7,#31
adr r0,L1
ldr r3,[pc,#24]
ldr r0,[sp,#100]
push {r4,lr}
pop {r3,pc}
add sp,#100
subs r0,#31
cmp r1,#24
adds r0,r0,r4
adds r0,r0,r6
L1: .word 0
.word 0
.word 0x11223344
