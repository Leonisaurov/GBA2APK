.syntax unified
.cpu arm7tdmi
.thumb
.global leaf
.ifndef variant
.equ variant,0
.endif
leaf:
 push {r4,r7,lr}
 mov r0,r8
 mov r1,r10
 push {r0,r1}
 movs r4,#12
 movs r7,#29
 mov r8,r4
 mov r10,r7
 .if variant==2
 // Called with SP=03007e00. This mirror aliases the saved R10.
 ldr r2,=0x0300fdf0
 str r7,[r2]
 .endif
 pop {r0,r1}
 mov r8,r0
 .if variant!=1
 mov r10,r1
 .endif
 pop {r4,r7}
 pop {r3}
 mov lr,r3
 bx lr
.align 2
.ltorg
