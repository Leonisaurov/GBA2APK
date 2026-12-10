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
 // 4bpp BG0 tiles, each has opaque even x and transparent odd x.
 .irp row,0,4,8,12,16,20,24,28
 set32 0x06000020+\row,0x01010101
 set32 0x06000040+\row,0x02020202
 .endr
 // 8bpp BG1 tiles, each has opaque x=0,1 modulo 4.
 .irp row,0,4,8,12,16,20,24,28,32,36,40,44,48,52,56,60
 set32 0x06004040+\row,0x00008181
 set32 0x06004080+\row,0x00008282
 .endr
 set16 0x05000000,0x294a
 set16 0x05000040,0x7c1f // non-backdrop decoy for transparent bank-2 index zero
 set16 0x05000042,0x001f
 set16 0x05000044,0x03e0
 set16 0x05000102,0x7c00
 set16 0x05000104,0x7fe0
 // 32x64 text. BG0 uses pages 24/25, BG1 pages 28/29.
 // Logical row 0 and row 63 at local row 31 of the second block.
 set16 0x0600c000,0x2001
 set16 0x0600cfc0,0x2002
 set16 0x0600e000,0x5001
 set16 0x0600efc0,0xe002
 // Off-map third blocks 26 and 30 must never supply logical row 64.
 set16 0x0600d000,0x2002*poison
 set16 0x0600f000,0xe002*poison
 set16 0x04000008,0x9800
 set16 0x0400000a,0x9c85
 set16 0x04000012,504*wrap
 set16 0x04000016,504*wrap
 set16 0x04000000,0x0300
idle:b idle
.ltorg
.org 0x1000
