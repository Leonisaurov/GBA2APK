/* Original QA cartridge: red at boot, latched blue after A, green center
 * witness. It never touches the cartridge save bus. Build for ARM7TDMI.
 */
.syntax unified
.arm
.section .text
.global _start
_start:
    b boot
.org 0xa0
.ascii "RESUME TEST RSMQ00"
.byte 0x96
.org 0xbd
.byte 0x5d
.org 0xc0
boot:
    ldr r0,=0x04000000
    ldr r1,=0x0403
    strh r1,[r0]
    mov r5,#31
    bl draw
    ldr r0,=0x04000130
poll:
    ldrh r1,[r0]
    tst r1,#1
    bne poll
    mov r5,#0x7c00
    bl draw
hold:
    b hold
draw:
    mov r2,#0x06000000
    mov r3,#160
    ldr r6,=0x03e0
row:
    mov r4,#0
column:
    mov r1,r5
    cmp r4,#108
    cmpge r4,#132
    movlt r1,r6
    // Pixels 0..107 also reached the previous LT condition.
    cmp r4,#108
    movlt r1,r5
    strh r1,[r2],#2
    add r4,r4,#1
    cmp r4,#240
    bne column
    subs r3,r3,#1
    bne row
    bx lr
.ltorg
.org 0x1ff
.byte 0
