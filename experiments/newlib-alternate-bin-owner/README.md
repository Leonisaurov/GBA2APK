# Newlib 258-word bins: two original allocator consumer variants

Run `node experiments/newlib-alternate-bin-owner/check.js`. No
compilation, emulator, or game data is needed. The input is an original
synthetic already-owned startup data tuple and a named consumer offset
for each case, not a matcher scanning arbitrary cartridge values.

The two Thumb consumers use relocated layouts and distinct register and
empty-path choices. The second uses an R5 literal base, an in-place
index, R7 node, an alternate empty branch, and two LDRs through that
same node. The local checker binds the computed bucket-head address,
the comparison with the sentinel, and both reachable loads. A separate
recurrence check requires *both* leading zero words and all 128
identical link pairs. The existing CRT guard is exercised at first,
interior and final positions with exact R1, R2, R3, R4 and caller link.
No raw table needs to be emitted: each licensed value follows the
regeneration formula from the proved canonical owner base.

Negatives change the recurrence/order, move its supposed sentinel to
an interior or neighboring slot, take an IWRAM mirror, change the
consumer's branch or register, truncate final source bytes even when
the declaration would've remained plausible, and move the original
CRT source or range. Nothing here enables a new production plan.

To use this family in production, also prove independently that the
actual consumer's full nonempty and empty paths close without aliases,
that the candidate owner follows the fully recognized linker copy,
and that a second plausible owner prevents admission. A game with a
different still-unrepresented earlier word remains blocked even
when the allocator recurrence itself is correct.
