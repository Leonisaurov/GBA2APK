.syntax unified
.cpu arm7tdmi
.thumb
.global publisher, intermediary, scheduler, worker
.ifndef variant
.equ variant,0
.endif
publisher:
 push {r4,lr}
 adds r4,r0,#0
 bl intermediary
 ldr r0,[r4,#4]
 ldr r1,=worker+1
 str r1,[r0,#0]
 pop {r4,pc}
 .align 2
 .ltorg
 .space 16
intermediary:
 .if variant==1
 movs r4,#0
 .elseif variant==2
 bx r3
 .else
 movs r2,#7
 .endif
 bx lr
 .align 2
 .space 16
scheduler:
 .if variant==3
 ldr r1,[r0,#4]
 .else
 ldr r1,[r0,#0]
 .endif
 bx r1
 .align 2
worker:
 bx lr
