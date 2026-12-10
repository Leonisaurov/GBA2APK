/* Count VBlank/visible transitions until the guest observes active-low Start. */
.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start:
    b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    ldr r7, result
    ldr r3, vcount
    ldr r0, keypad
    .if warm
    mov r4,#0x4000
1:
    mov r6,#11
    add r6,r6,#1
    eor r6,r6,#4
    add r6,r6,#3
    subs r4,r4,#1
    bne 1b
    .endif
    ldr r4, thumb_key
    bx r4
.align 2
result: .word 0x02000900
vcount: .word 0x04000006
keypad: .word 0x04000130
thumb_key: .word thumb_entry+1

.org 0x320
.thumb
thumb_entry:
    movs r1,#0
    movs r5,#0
    movs r6,#8
    ldrh r2,[r3]
    str r2,[r7,#8]
poll:
    ldrh r2,[r0]
    tst r2,r6
    beq pressed
    subs r1,r1,r2
    adds r5,#1
visible:
    ldrh r2,[r3]
    cmp r2,#159
    bhi visible
blank:
    ldrh r2,[r3]
    cmp r2,#159
    bls blank
    b poll
pressed:
    str r5,[r7]
    str r1,[r7,#4]
    str r2,[r7,#16]
    ldrh r2,[r3]
    str r2,[r7,#12]
    ldr r0, done
    bx r0
.align 2
done: .word finished

.org 0x400
.arm
finished:
    mov r0,#0x7c000000
    orr r0,r0,#0x00590000
    orr r0,r0,#0x00002a00
    orr r0,r0,#0x000000b1
    str r0,[r7,#20]
    mov r0,#0
terminal:
    b terminal
.org 0x500
