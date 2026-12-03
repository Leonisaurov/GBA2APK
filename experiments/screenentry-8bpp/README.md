# 8bpp ScreenEntry across all four screenblocks

Run `bash check.sh MGBA_0_10_5_CORE SCRATCH_DIRECTORY` with GNU ARM
binutils, Node, Python and a JDK. The original 4 KiB ARM fixture
has three variants and is translated to two detached blocks.
No game data, Android or production changes.

A 64×64-cell text BG scrolls to X=Y=248, crossing both seams at
(8,8). All four screenblocks select tile 513 (64-byte stride).
Tile 1 is a decoy for dropping the high index bit, and all four
source texel indices are above 127. The quadrants use none,
H, V and H+V respectively. The control removes only the flips;
exactly 192 pixels in the three flipped quadrants change.

A third variant keeps all flips but changes only the four palette-bank
nibbles. The harness checks the ROM variants are identical except those
four upper nibbles, with all twelve tile index and flip bits identical,
and then requires **zero** RGB555 differences. This proves that the
eight-bit tile indices, not the ScreenEntry's bank nibble, select colors
for this ordinary 8bpp consumer.

The independent pixel formula, local pinned mGBA, and detached JVM
match 38,400 RGB555 pixels per variant at F4. This checks the text
runtime seam and bank invariance, not resource discovery, affine maps,
dynamic updates or physical hardware timing.
