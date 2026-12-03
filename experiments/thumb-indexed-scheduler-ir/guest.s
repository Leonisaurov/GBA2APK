.syntax unified
.cpu arm7tdmi
.thumb
.global entry, scan, advance, alternate_entry
.ifndef layout
.equ layout,0
.endif
.ifndef mutant
.equ mutant,0
.endif
.if layout
.equ base,0x03002000
.equ shift,3
.equ scale,3
.equ lim,11
.equ activeoff,19
.equ slot,24
.org 0x240
.else
.equ base,0x02002080
.equ shift,4
.equ scale,2
.equ lim,9
.equ activeoff,21
.equ slot,12
.org 0x200
.endif
entry:
 movs r6,#0
 movs r7,#1
 b scan
scan:
 lsls r0,r6,#shift
 adds r0,r0,r6
 lsls r0,r0,#scale
 ldr r1,arena_literal
 adds r4,r0,r1
 adds r5,r4,#0
 adds r5,#activeoff
 ldrb r1,[r5]
 .if mutant==2
 movs r0,#2
 .else
 adds r0,r7,#0
 .endif
 ands r0,r1
 cmp r0,#0
 beq advance
 .if mutant==3
 ldr r1,[r4,#slot+4]
 .else
 ldr r1,[r4,#slot]
 .endif
 adds r0,r4,#0
 bl veneer
 .if mutant>=5 || layout==1
post_call:
 ldrb r1,[r5]
 adds r0,r7,#0
 ands r0,r1
 cmp r0,#0
 beq advance
 .if mutant==6
 adds r6,#1
 .else
 adds r0,r4,#0
 .endif
 bl post_leaf
 .endif
advance:
 .if mutant==1
 adds r0,r6,#2
 .else
 adds r0,r6,#1
 .endif
 lsls r0,r0,#24
 lsrs r6,r0,#24
 cmp r6,#lim
 .if mutant==4
 bhi scan
 .else
 bls scan
 .endif
 bx lr
.align 2
veneer:bx r1
post_leaf:
 .if mutant==5
 movs r7,#2
 .else
 movs r2,#31
 .endif
 bx lr
alternate_entry:
 .if mutant==7
 b post_call+2
 .else
 b scan
 .endif
.align 2
arena_literal:.word base
.org 0x500
