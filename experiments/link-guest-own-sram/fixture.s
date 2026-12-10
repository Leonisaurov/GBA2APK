.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b boot
.org 0xb2
.byte 0x96
.org 0xc0
boot:
    mov r8,#0x02000000
    mov r4,#100
    mov r11,#0                   @ debounced parent A latch
    str r4,[r8]
    mov r12,#0x0e000000
    ldrb r3,[r12,#2]             @ restore only this instance's battery record
    cmp r3,#0x5a
    bne fresh
    ldrb r4,[r12]
    ldrb r3,[r12,#1]
    str r4,[r8]
    str r3,[r8,#4]
    str r3,[r8,#16]              @ count of the last explicit save
fresh:
    ldr r1,sioctrl
    strh r0,[r1,#2]            @ SEND, actual guest write
    strh r2,[r1]               @ set multiplayer mode/IRQ
    b poll
poll:
    ldrh r3,[r1]
    tst r3,#0x40
    bne error
    tst r3,#0x80
    bne poll
    tst r3,#8
    beq poll
    ldr r9,ifreg
    ldrh r4,[r9]
    tst r4,#0x80
    beq maybe_save
    ldr r7,slots
    ldrh r5,[r7]                @ parent's guest-visible slot
    ldrh r6,[r7,#2]             @ child's guest-visible slot
    ldr r10,empty
    cmp r5,r10
    beq error
    cmp r6,r10
    beq error
    tst r3,#4                   @ choose the other player's payload
    moveq r4,r6
    movne r4,r5
    ldr r3,[r8]
    add r3,r3,r4
    str r3,[r8]                 @ guest-applied semantic inventory
    str r4,[r8,#12]             @ actual consumed peer payload
    ldr r3,[r8,#4]
    add r3,r3,#1
    str r3,[r8,#4]              @ count actual applied rounds
    mov r3,#0x80
    strh r3,[r9]                @ acknowledge SIO IF
    ldrh r3,[r1]
    tst r3,#4
    addeq r0,r0,#13
    addne r0,r0,#7
    strh r0,[r1,#2]              @ guest stages a distinct next offer
    b poll
maybe_save:
    ldrh r7,[r1,#8]
    tst r7,#2                    @ explicit guest B to commit its own record
    bne maybe_start
    ldr r5,[r8,#4]
    ldr r6,[r8,#16]
    cmp r5,r6
    beq maybe_start              @ blank, or same guest generation
    ldr r6,[r8]
    strb r6,[r12]
    strb r5,[r12,#1]
    mov r6,#0x5a
    strb r6,[r12,#2]
    str r5,[r8,#16]
maybe_start:
    tst r3,#4                   @ only parent can start
    bne poll
    ldrh r7,[r1,#8]              @ KEYINPUT
    tst r7,#1                    @ A is active low
    movne r11,#0
    bne poll
    cmp r11,#0
    bne poll
    mov r11,#1
    orr r2,r2,#0x80
    strh r2,[r1]                 @ translated parent requests round
    b poll
done:
    b done
error:
    mov r3,#0x2a
    str r3,[r8,#8]
    b done
.align 2
sioctrl: .word 0x04000128
slots:   .word 0x04000120
ifreg:   .word 0x04000202
empty:   .word 0x0000ffff

.ascii "SRAM_V113\0"
