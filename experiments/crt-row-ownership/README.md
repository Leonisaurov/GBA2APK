# CRT row ownership is not closed if one row is absent

Run `node experiments/crt-row-ownership/check.js` for the independent
original ARM descriptor fixture. No emulator, compiler invocation,
external attestation or game is involved. The two-row case is fully
modeled; an unresolved copy row still appears in an optional partial
plan alongside its valid fill row, but strict closure fails. Replacing
the second row with an early legal terminator even produces a strict
one-row plan; that still does not close the independently specified
two-row recipe. A malformed terminator is rejected entirely.

For the pinned public Apotris 4.2.0 structural observation, run:

```sh
node experiments/crt-row-ownership/apotris.js /path/to/checkout /path/to/public/Apotris.gba
```

The adapter labels the already existing owner contributions to
closedPlans using an in-memory copy of the diagnostics module, and
requires its serialized plan objects to equal the ordinary ones.
Only model names, counts, relative gaps, and independently bounded
access shapes are printed, never raw ROM words. Strict returned no
plan for this title. The partial data row has 631 words: 541 from
timed frame duration/duty, 8 xoshiro state, 1 selection, 1 smoothing
shift, 2 for key repeat and 5 reentrancy words. The five unowned
ranges contain 73 words (18 initial zero, 55 nonzero).

The separate optional byte proof owns +16 and +17 within one of those
words, not the four-byte word. An adjacent literal/use inspection of
already modeled executable-bank instructions independently finds just
those two byte reads among the gaps; it deliberately does not attempt
arbitrary indirect/aliased flow and cannot demonstrate that all other
gaps are unused. Even with the two byte receipts, there are 290
unowned byte lanes. Neither row membership, a zero bit pattern,
physical copy length nor partial plan existence is proof of complete
initialized ownership. No production behavior changes.
