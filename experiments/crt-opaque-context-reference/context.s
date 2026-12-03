/* Original isolated fixture: returning a canonical context reference is
   distinct from letting the translated guest read any target lane. */
.syntax unified
.cpu arm7tdmi
.equ Slot,0x03000ce0
.equ Context,0x03001540
.equ EndContext,Context+32
.arm
.global _start
_start:b boot
.org 0xb2
.byte 0x96
.org 0x200
boot:
    msr cpsr_c,#0x9f
    ldr r0,=entry
    bx r0
.ltorg
.thumb
.thumb_func
entry:
    bl get_context
read_target:
    ldr r3,[r0,#4]  /* must refuse while the region stays unmaterialized */
write_path:
    bl get_context
    str r3,[r0]
halt:b halt
.thumb_func
get_context:
    ldr r2,=Slot
    ldr r0,[r2]
    bx lr
.ltorg
.balign 4
binding:
.word Context
.word 0xc3914ef8
.org 0x40100
