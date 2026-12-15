# BLDY: scanline timing and brightness target routing

Run `tools/tests/check-bldy-cpu-phase-mgba.sh /path/to/mgba /path/to/static-build`
with the stock 32-bit renderer from mGBA 0.10.5, commit
`26b7884bc25a5933960f3cdcd98bac1ae14d42e2`.

The second scene shifts direct-color BG2 rightward in source coordinates by
one pixel. Its final screen column lies outside the bitmap aperture and
reveals the independently colored backdrop. The target mask selects neither
layer, only BG2, only backdrop, or both. This catches cross-layer mask
leakage even when the backdrop is not the first pixel on most of the
scanline. Brighten and darken are tested separately, with coefficients
including zero, intermediate strengths, sixteen, and values above sixteen
with reserved bits set. The original full-width BG2 cases remain.

A synthetic ARM or Thumb STRH changes BLDY in visible drawing or HBlank, at
two relocated store addresses. The independent model changes the current
scanline in HDraw and the following one in HBlank. It predicts each full
240×160 frame. Both generated programs pass the static detached audit and
are compiled and run after the synthetic ROM has been removed.

The JVM uses RGB555 brightness arithmetic, while stock 32-bit mGBA expands
colors and applies brightness in packed RGB888 lanes, before the probe
reduces the result to five bits per component. The test compares each
runtime to its own independent arithmetic model rather than treating
rounding differences as evidence of a timing or target-routing defect.
It does not claim hardware subscanline timing or hardware brightness
parity.
