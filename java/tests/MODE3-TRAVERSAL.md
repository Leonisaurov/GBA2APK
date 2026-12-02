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
