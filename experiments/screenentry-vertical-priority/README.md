# Vertical 32×64 text seam with mixed-depth priority

Run `bash check.sh MGBA_0_10_5_CORE SCRATCH_DIRECTORY` using GNU ARM
binutils, Node, Python and a JDK. The original 4 KiB test compiles
to two blocks, then runs on Java without cartridge data. It is not
the horizontal or four-page ScreenEntry test.

Two 32×64 text backgrounds scroll vertically to Y=248 so each
crosses its own two screenblocks at y=8; no horizontal seam is
involved. BG0 is 4bpp with a nonzero bank (including a colored
decoy at bank index zero); BG1 is 8bpp with indices >127 and
different ignored bank nibbles. Different tile colors above and
below make the page visible. Each half of the scene contains
pixels where only BG0 is opaque, only BG1 is opaque, both are
transparent, and both are opaque. Value zero must let the other
layer or backdrop show regardless of the configured priority.

The control swaps only the two text priorities. The full-frame
analytic oracle and independently pinned mGBA match detached
Java on all 38,400 RGB555 pixels at F4 in both cases. Exactly
32 pixels change under the swap, exclusively where both layers
are opaque, above and below the vertical seam. This is runtime
rendering coverage, not offline resource discovery, DMA phase or
hardware/Android validation.
