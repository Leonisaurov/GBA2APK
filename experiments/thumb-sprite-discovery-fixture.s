@ Original diagnostic fixture, not a ROM or a runtime code path.
.syntax unified
.cpu arm7tdmi
.thumb
.section .text,"ax",%progbits
.space 0xc0
.if LAYOUT
  .space 0x42
  .equ spriteBase, 0x03001200
  .equ taskBase, 0x02004c00
  .equ spriteStride, 56
  .equ spriteCount, 21
  .equ taskStride, 44
  .equ taskCount, 12
.else
  .equ spriteBase, 0x02021000
  .equ taskBase, 0x03004000
  .equ spriteStride, 36
  .equ spriteCount, 32
  .equ taskStride, 28
  .equ taskCount, 8
.endif

.global writerCaller
writerCaller:
    push {lr}
    bl writer
    pop {r0}
    bx r0

.global writer
writer:
    push {r4,lr}
.if LAYOUT
    adds r4,r0,#0
.else
    lsls r4,r0,#0
.endif
.if LAYOUT
writerHelperRead:
    ldr r0,[r4,#44]
writerHelperArg:
    movs r1,#137
.endif
    bl ownerLeaf
.if LAYOUT
resetFirstOwner:
    ldr r0,[r4,#44]
resetFirstValue:
    movs r1,#7
resetFirstStore:
    strh r1,[r0,#24]
    ldr r1,[r4,#44]
    movs r0,#51
resetSecondStore:
    strh r0,[r1,#50]
.endif
writerSetterRead:
    ldr r1,[r4,#44]
    ldr r0,=callback+1
.global sourceStore
sourceStore:
    str r0,[r1,#12]
    pop {r4}
    pop {r0}
    bx r0
ownerLeaf:
.if LAYOUT
    adds r3,r0,#3
    negs r1,r1
    adds r3,#14
helperFirstStore:
    strb r1,[r3,#2]
helperSecondAddress:
    adds r0,#33
helperLoad:
    ldrb r1,[r0,#0]
    movs r2,#32
    orrs r1,r2
    movs r2,#13
    lsls r2,r2,#2
    ands r1,r2
helperSecondStore:
    strb r1,[r0,#0]
helperReturn:
    bx lr
.else
    movs r2,#94
    bx lr
.endif

.global spriteDispatch
spriteDispatch:
    push {r5,r6,lr}
    movs r6,#0
    ldr r5,=spriteBase
spriteLoop:
    ldrb r2,[r5,#29]
    movs r3,#1
    ands r2,r3
    cmp r2,#1
    bne spriteSkip
    ldr r1,[r5,#12]
    lsls r0,r5,#0
.global dispatcherCall
dispatcherCall:
    bl veneer
spriteSkip:
    adds r5,#spriteStride
    adds r6,#1
    cmp r6,#spriteCount
    blo spriteLoop
    pop {r5,r6}
    pop {r0}
    bx r0
veneer:
    bx r1

.global actorDispatch
actorDispatch:
    push {r4,lr}
    lsls r4,r0,#0
    cmp r4,#taskCount
    bhs actorExit
    movs r2,#taskStride
    muls r0,r2
    ldr r3,=taskBase
    adds r2,r3,r0
    ldr r1,[r2,#4]
    ldr r0,=actorDispatch+1
    cmp r1,r0
    bne actorExit
    ldrb r0,[r2,#25]
    cmp r0,#1
    bne actorExit
    ldrh r0,[r2,#16]
    ldrh r3,[r2,#18]
    lsls r3,r3,#16
    orrs r0,r3
    ldrb r3,[r0,#30]
    cmp r3,r4
    beq actorExit
    movs r0,#0
actorExit:
    pop {r4}
    pop {r1}
    bx r1

callback:
    push {lr}
    ldrh r2,[r0,#6]
    cmp r2,#0
    beq phaseZero
    b otherPhase
phaseZero:
    movs r0,#39
    pop {r1}
    bx r1
otherPhase:
    movs r0,#14
    pop {r1}
    bx r1

.ltorg
