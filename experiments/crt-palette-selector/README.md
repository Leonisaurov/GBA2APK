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

## Separate optional initialization-only proof

The optional matcher is narrower than the fully range-checked synthetic
consumer. It matches an exact CRT-owned canonical word, a writer that
constructs -1 and uses the same slot, and an LDR → ADD #1 → BEQ title
edge whose possible title leaves converge on a halfword store to exactly
BG palette entry 0. In the contrast form, both title leaves must be
closed; no non-title index or mutable writer is changed or claimed.
It emits only semantic `-1`, and the CRT guard still requires caller,
exact source, destination, remaining size, and the declared copy end.
No adjacent value, palette color, or alternative range is emitted.

The tests deliberately alter a later dynamic bound and the next source
word without changing the plan, but reject alias, adjacent/non-palette
sink, wrong width, wrong zero test, different initialized word, and
different reset destination. Factory and recompiler CLI are unchanged;
the separately named option
`collect(rom,{experimentalPaletteSentinel:true})` is only a private
candidate. This is not proof of the dynamic selector range or complete
startup. The assembled fixture already exercises the stronger dynamic
range property independently in mGBA.
