# Original CRT mutable background palette selector witness

```sh
bash experiments/crt-palette-selector/check.sh /trusted/mgba_libretro.so
```

An original Thumb guest binds one 32-bit initialized selector to an exact
CRT R1/R2/R4 copy, not an adjacent word. The title writer constructs
`-1` and the distinct skin writer accepts only unsigned values 0–2.
The reader recognizes the title sentinel, rejects other out-of-range
values independently, and indexes a separate 3-halfword color table.
Both legal paths join at exactly one halfword store to `05000000`
(BG palette entry 0). Palette entry 1 and a separately written neighbor
in IWRAM serve as canaries.

mGBA observes title color, legal skin color, the same skin color and
selector after rejecting value 3, then title color again. It also checks
both canaries. The static checker uses the fixture's ELF symbols solely
as witness metadata, confirms exact branch/operand relations, and
rejects 13 mutations covering mirror/copy/owner/color table bounds,
neighboring reads and writes, extra literal reference, and adjacent
palette destinations. It is **not** a production verifier and never
grants the rest of a CRT copy. No actual game ROM or bytes are included.

For production consideration the owner must carry a proof of every
writer's value domain and of the consumer's exact palette destination.
A consumer lacking its own bound may still be valid if all possible
callers establish the enum range, but exact author source and observed
constants alone are not a closed machine-level proof. Do not widen
admission until that gap is closed. A future lowering should derive
the initializer from the recognized sentinel writer, then bind exactly
one CRT word with original writeback and mutable runtime semantics.
