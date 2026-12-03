.syntax unified
.cpu arm7tdmi
.arm
.global _start
_start: b setup
.org 0xb2
.byte 0x96
.org 0x200
.macro set16 dest, val
 ldr r0,=\dest
 ldr r1,=\val
 strh r1,[r0]
.endm
.macro set32 dest, val
 ldr r0,=\dest
 ldr r1,=\val
 str r1,[r0]
.endm
setup:
 // 64-byte tile 513 occupies VRAM offset 0x8040 rather than 0x0040.
 // Alternate solid decoy tile at index 1 catches truncation of bit 9.
 .irp row,0,8,16,24
 set32 0x06008040+\row,0x81818181
 set32 0x06008044+\row,0x82828282
 set32 0x06008060+\row,0xc1c1c1c1
 set32 0x06008064+\row,0xc2c2c2c2
 set32 0x06000040+\row,0x7f7f7f7f
 set32 0x06000044+\row,0x7f7f7f7f
 set32 0x06000060+\row,0x7f7f7f7f
 set32 0x06000064+\row,0x7f7f7f7f
 .endr
 set16 0x05000000,0x294a
 set16 0x050000fe,0x7fff
 set16 0x05000102,0x001f
 set16 0x05000104,0x03e0
 set16 0x05000182,0x7c00
 set16 0x05000184,0x7fe0
 // 64x32 text, page 24 and 25. Palette nibble is ignored in 8bpp.
 set16 0x0600c03e,0x5201+(0x0400*flips)
 set16 0x0600c800,0xe201+(0x0800*flips)
 set16 0x04000008,0x5880
 set16 0x04000010,248
 set16 0x04000000,0x0100
idle:b idle
.ltorg
.org 0x1000
