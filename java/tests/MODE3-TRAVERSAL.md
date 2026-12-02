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
