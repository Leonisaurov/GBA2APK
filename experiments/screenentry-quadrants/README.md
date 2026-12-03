# 64×64 text ScreenEntry seam through all four screenblocks

Run `bash check.sh MGBA_0_10_5_CORE SCRATCH_DIRECTORY` with Node, ARM
binutils, Python and a JDK. Builds two variants of one original 4 KiB
guest and runs the JVM after removing the input ROM. No game/Android.

A 64×64-cell text map occupies **four** 32×32 screenblocks. Two
screenblocks describe 64×32 or 32×64. Separate map-layout and
tile/flip field witnesses found locally did not establish this
four-page seam through final RGB output.

The guest scrolls both axes to 248 pixels, so the horizontal and
vertical seams meet at framebuffer (8,8). The four visible entries
come from local (31,31), (0,31), (31,0), and (0,0) in pages 0–3,
with distinct palette banks. They use a non-symmetric 4bpp tile
with index 257 and a decoy at index 1 to make truncation visible.
The authored control clears only bit 10/11 flips, and the other
variant uses H, V, and H+V in distinct quadrants. The full independent
pixel model and pinned mGBA agree with detached Java at F4 for both
variants: 38,400 RGB555 pixels each. Changing flips changes exactly
192 pixels, confined to the three affected quadrants; the backdrop,
palette-bank selection and tile index are unchanged.

This covers the runtime text-ScreenEntry consumer for one geometry
and bpp, not offline map discovery/ownership, Bg DMA timing,
8bpp/affine maps, or hardware verification. No source runtime changes.
