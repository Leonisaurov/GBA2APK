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
 // VRAM charblock 0, tile 257. Index 1 is a visibly different decoy.
 .irp row,0,4,8,12
 set32 0x06002020+\row,0x22221111
 set32 0x06002030+\row,0x44443333
 set32 0x06000020+\row,0xffffffff
 set32 0x06000030+\row,0xffffffff
 .endr
 set16 0x05000000,0x294a
 .irp bank,2,3,4,5
 .irp texel,1,2,3,4,15
 set16 0x05000000+32*\bank+2*\texel,(\bank<<10)|(\texel<<5)|\texel
 .endr
 .endr
 // Row/column 31 on one side of each seam, 0 on the other.
 set16 0x060087fe,0x2101
 set16 0x06008fc0,0x3101+(0x0400*flips)
 set16 0x0600903e,0x4101+(0x0800*flips)
 set16 0x06009800,0x5101+(0x0c00*flips)
 // Text BG0, 64×64 cells (four screenblocks), base screenblock 16.
 set16 0x04000008,0xd000
 set16 0x04000010,248
 set16 0x04000012,248
 set16 0x04000000,0x0100
idle:b idle
.ltorg
.org 0x1000
