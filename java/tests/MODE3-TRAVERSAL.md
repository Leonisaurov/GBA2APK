# Detached board traversal permutations

`bash java/check-mode3-traversal.sh` validates four typed orders:
column-major, row-major, reverse row-major, and bottom-up columns.
The independent synthetic order builder checks two physical layouts
and 4×4 and 3×2 logical geometry. The actual unrolled Thumb adjacency
consumer is only proven for 4×4. Wrong data/order, shortened input,
or a changed branch invalidates admission. The JVM test verifies full
and empty-cell outcomes and rejects wrong table identity and cursor
stride or range, even when the effective address is in a different
valid direction's adjacent order.

Only the eight original table loads of this exact adjacency routine
are lowered. It uses the first two of the four verified orders.
The live board, table, row cursor and secondary absolute cursor must
agree. Reads are expressed as arithmetic, without a raw ROM table
or a generic table API. The movement processor is a distinct
unproven consumer and cannot use this plan.

Independent 2048 1.01 detached holdout: Start at zero-based frame
40 and release at 41 reaches a stable board and completes frame
100. Candidate F80/F100 are identical and mGBA F80/F100 are also
identical within this replay; the settled comparison differs at
2,286 pixels (6,796 channels at RGB5), entirely within two board cells
(0 and 5, row-major), not a host frame-number offset. Start plus Left
after the settled capture (80:0x20, 81:0) crosses into a different
movement routine at 08000e94 in frame 82 and fails closed at its
first unproved table access, 08001914. This verifies entry into
the move path, not a completed move or matching game state.

## Movement iterator consumer

`bash java/check-mode3-move.sh` checks the separate movement iterator,
using four directions at two line positions. The initialization loads
the exact same proved permutation table three ways, derives its line
pointers from the incoming direction, and the proved backedge advances
one line. The four selected LDRs read a specific lane, not any word
inside a valid-looking range. At runtime the live board base, saved
direction, line and lane must match the actual source register.
Wrong order, line, adjacent lane, malformed literals or backedge
are negative controls. No other table or raw loader is added.

On the official 2048 1.01 Start holdout, neutral remains unchanged
through F100. Left after F80 proceeds through all sixteen original
iterator reads and stops in the redraw during F82 at 08001054
(dispatch block) on coordinates at 08001854, a different caller.
This starting board has a single occupied cell already at the left
edge. A Right control begins changing the board (from one occupied
cell to temporarily all zero) but stops before completing the move,
on a later order access at 08001984 in dispatch block 08000fda.
Neither path establishes a completed, visually matching move.

## Completed Left/Right moves with phase-matched startup input

The movement destination lowering separately proves the three observed
load sites that read an indexed lane during a move. The table literal,
live board, saved direction, current line, aligned index and same-line
bounds must agree. Next-line words and other aligned but unowned
orders are not authorized. The redraw lowering proves a separate
full-board loop with postincremented RAM cursor, matched x/y cursor,
old bank base, stride and the live cell type. It reuses the existing
atlas; the compiler does not acquire any other resource region.

`bash java/check-mode3-redraw.sh` exercises exact redraw pixels and
rejects the next coordinate pair, a changed saved cursor and the
adjacent image's type. The movement fixtures also exercise the three
variable destination loads at two positions and both directions.

The independent official ROM holdout used zero-based Start press and
release at `31:8,32:0` (translated JVM) versus `40:8,41:0` (mGBA).
These inputs independently give the same original startup seed; no
RNG behavior is changed. The two optional suffixes, identical in both
engines, are `80:20,81:0` (Left) or `80:10,81:0` (Right). All
three runs reached F105 with exactly 38,400 matching RGB5 pixels.
The live JVM board before input had type 1 at cell 5 for all paths;
at F105 neutral still had cell 5, Left had cells 4 and 12, and Right
had cells 7 and 12. Thus these are two completed, distinct observed
moves, not a shared unchanged image. This is not an assertion about
every input sequence or Android packaging/device behavior.

The same cold no-cartridge holdout also covers vertical inputs. With
the same Start and release indices above, use either `80:40,81:0`
(Up) or `80:80,81:0` (Down) in both engines. At F105 each route
matched all 38,400 RGB5 pixels against its own mGBA reference; the
two game images differed from each other and from the neutral
control. At F80 both runs had one type-1 tile at cell 5. At F105
Up had cells 1 and 12 and Down had cells 12 and 13; the saved neutral
control retained cell 5. No compiler changes were needed. These
are single-move holdouts, not coverage of merges or later gameplay.

## Forced merge and no-merge control

Use the same seed-aligned Start input above, then `80:20,81:0` to
place two type-1 tiles in cells 4 and 12. The no-merge control adds
no further input and is still unchanged at F145 (detached Java and
mGBA match all 38,400 RGB5 pixels). The merge route adds
`110:40,111:0` to combine those two tiles. Detached Java reaches the
type-2 tile at cell 0 during F113, but cannot complete the redraw:
the blitter at 08001210 from LR 08000d53 reads an unproved glyph at
0802c1e4 (base 0802bf14, index 4, stride 180, 8×11 RGB555). With the
cartridge attached as a diagnostic only, that same Java input replay
completes F145 and matches mGBA pixel for pixel (RGB5). No detached
post-merge rendering, subsequent spawning, or chain-merge coverage is
implied by this result.

The decimal glyph lowering resolves the detached merge redraw.
`bash java/check-mode3-decimal-glyphs.sh` verifies ten complete
8×11 RGB555 images at 180 bytes per record, the exact Thumb decimal
draw loop and its BL, and the live saved base, stride, decimal value
and slot in the caller's frame. An eleventh image of the same geometry
is deliberately rejected, as are wrong digit, slot, base and LR.
Both relocated fixture layouts admit exactly ten records.

With this lowering, the cold detached merge above reaches F145 and
matches all 38,400 RGB5 pixels of the independent mGBA result.
The JVM board has type 2 at cell 0 and a newly spawned type 1 at
cell 9, while the no-merge control still has type 1 at cells 4
and 12. No RNG or save behavior was modified. Multiple successive
merges and Android execution are not covered.
