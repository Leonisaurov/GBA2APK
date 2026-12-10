# Detached Mode 3 coordinate grid

`bash java/check-mode3-coordinate-grid.sh` checks two distinct row-major
layouts (including a rebase) in Node and selected translated cells in
Java without a cartridge. The positive guest dispatch verifies the
actual x/y arguments to the original Thumb blitter. Modified control
flow, wrong geometry, the neighboring pair beyond a valid table, and
a mismatched live ROM/RAM cursor fail closed.

A fixed-count Thumb loop proves paired raster coordinate reads by
checking the directly called blitter, both cursor increments and the
exact loop termination. The declared number of RAM cell bytes gives
the coordinate record count. Only a geometry that accounts for
every pair produces arithmetic projections. No raw resource span or
generic cartridge lookup is installed. At each original LDR site,
the RAM index, RAM limit and ROM pointer must agree. Other consumers of
the same coordinate table and selection of the subsequent bitmap are
not automatically admitted.

Real holdout with the official 2048 1.01 ROM kept outside the repo:
the detached Start replay proceeds past both original coordinate loads
at 08000b7c/08000b7e in frame 46. Next it stops in the RGB555 blitter
08001210 at 0802c61c, the first resource of a *separate*, dynamically
indexed image bank. Neither a complete frame 46 nor gameplay was
verified by this change.

## Single-cell update consumer

`bash java/check-mode3-indexed-coordinates.sh` covers a distinct
register-index shape: the original Thumb code stores the new cell
type, computes `index << 3`, reads x via r7+indexOffset and y via
the materialized pointer, and calls the same blitter. The board,
coordinate table, tile stride and atlas base must all be derived from
literals in the proved and relocated sequence. Runtime checks the
live board and table identities and the aligned offset of each
component; the original RAM store and draw call remain intact.
Both layouts pass Node and the detached JVM verifies indexes 0 and
3, negative/neighbor indexes, wrong board and wrong table.

The Start replay now passes the coordinate reads in frame 62; the
same update call then tries to use atlas type 1 (0802d040), but the
existing atlas proof covers the full-board producer, not this
single-cell producer. It still fails closed before a complete frame
62. This change does not verify a stable board capture or movement.
