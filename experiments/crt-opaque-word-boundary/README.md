# Opaque intermediate Thumb CRT word: **rejected by current backend**

```sh
bash experiments/crt-opaque-word-boundary/check.sh
```

One original three-word Thumb CRT fixture uses LDMIA / STMIA pair,
SUBS, and BNE back to the load. The final word is known and is
observed after return; the middle word is the one that would be
opaque. The experiment never modifies the translator or runtime.
Only the reference Java witness attaches this original synthetic
cartridge, solely so the actual scheduler can expose the true R0.

Three independent counterexamples run in the same JVM test:

* With a block observer, dispatch of the final load exposes the
  previous middle word in R0 before it is overwritten.
* Starting the middle iteration one cycle before the frame boundary,
  with IRQ masked, no DMA and no observer, the frame completes with
  the middle value still live in R0 and the final load pending.
* Starting the middle iteration with a one-block CPU budget and no
  observer, the budget error similarly exposes that state.

The hypothetical semantic model admits only an exact closed retirement
window extending through the next *known* architectural overwrite.
A preserved ordinary BNE creates a dispatch boundary, and an IRQ,
DMA, debugger, checkpoint, timing deadline, failed read, or
cancellation anywhere in that interval blocks admission. A known
last word is necessary for this design, but not sufficient; a final
opaque word requires a separate proved overwrite before every exit.

For a future gated implementation the unknown destination must be
recorded as unreadable **data** on all four lanes, with any previous
execute permission revoked and no write of placeholder zero or old
value. The Node model checks these properties while leaving backing
cells unchanged; it does not claim the Java snapshot schema already
supports this. The proof must also retain the exact bus wait/fetch and
device advancement of both original iterations. It must refuse before
any side effect whenever retirement, cancellation or visibility at the
seam cannot be guaranteed. There is no such exact fused atom for this
loop in the current backend. Do not reuse a code-preparation helper,
skip timing, or enable this translation on the strength of the fixture.
