# Thumb POP-to-PC return with balanced stack

Run `bash check.sh SCRATCH_DIRECTORY TRUSTED_MGBA_0.10.5_LIBRETRO`
with GNU ARM binutils, Python, Node and a Java 8-targeting JDK.
This original fixture enters Thumb from ARM and calls a Thumb leaf
by BL. The leaf uses a real multi-register PUSH with LR, and
`POP {R4,R7,PC}` restores the stack words and returns to Thumb.
The outer wrapper explicitly BX-es to the saved ARM continuation;
the test does not assume Thumb POP-to-PC can perform that switch.

Both mGBA and detached Java (zero cartridge bytes) agree on the
inner tagged link, both aligned intermediate SP values, final SP
and ARM mode, both boundary sentinels, and the three registers.
A sibling uses a different register list of the same size, proving
that balanced SP and a valid returned PC still do not imply ABI
preservation. No exceptional/empty lists, misaligned stack, hardware
timing, commercial title, permission or production change is included.
