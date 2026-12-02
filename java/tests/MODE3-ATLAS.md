# Detached Mode 3 cell-indexed atlas

Run `bash java/check-mode3-atlas.sh`. The coordinate loop is verified
first. An atlas member is a complete aligned RGB555 image of exactly
the grid's horizontal and vertical tile pitch and exactly the
observed record stride: two halfword dimensions and the pixels.
Only consecutive full members are admitted; different-geometry
neighbors do not count. Overlaps with the coordinate table, loop or
literal pools are rejected. The proof is bounded, with no general
ROM-range processor.

The original guest still calculates the image pointer from the live
cell and performs its own clipping and stores. At admitted read sites,
the original LR, saved board cursor, paired coordinate cursor, stride,
bank base, board limit and live cell type must match. The selected
image's source must agree, as must each individual pixel read's role,
width and bounds. Invalid type, moved cursor or unrelated image
remains unsupported.

The synthetic fixtures cover two atlas geometries and relocations,
side-by-side types, grid and bitmap neighbors, malformed stride and
pixel encoding, both valid JVM types and invalid index/stride/owner.
The official 2048 1.01 ROM, not included here, contributes an
independent 12-member 36×36 holdout. The detached Start replay advances
from a frame 46 bitmap error to a frame 62 error in a distinct
coordinate consumer (08001782 block, 08001854 data). The same-number
frame 61 comparison against mGBA differs in 9,888 RGB5 channel
values. Input during initial board draw does not verify a gameplay
move; no visual or APK parity is claimed.
