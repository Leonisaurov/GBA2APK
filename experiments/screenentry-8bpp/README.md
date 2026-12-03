# 8bpp ScreenEntry across the horizontal page seam

Run `bash check.sh MGBA_0_10_5_CORE SCRATCH_DIRECTORY` with GNU ARM
binutils, Node, Python and a JDK. A tiny original 4 KiB ARM test in
two variants is translated to two detached blocks. No game data,
Android or production changes.

An ordinary 64×32-cell text BG scrolls to X=248 so the horizontal
screenblock seam falls at x=8. Both sides select tile 513 at 64 bytes
per tile. A different tile at index 1 is a decoy for dropping the
high ScreenEntry index bit. All four source color indices are above
127. The two ScreenEntries have different nonzero palette bank bits,
which must be ignored by the 8bpp consumer; colors come from the
full byte in the tile. On the two sides use H and V flips respectively,
then clear only the flip bits for the control.

Independent pixel formula, local pinned mGBA, and Java running
without its ROM match exactly at F4, 38,400 RGB555 pixels per variant.
Exactly 128 pixels change between variants and no pixels outside
the two marked tiles change. This is consumer coverage for the
horizontal text seam, not resource discovery, 8bpp affine maps,
dynamic updates or physical hardware timing.
