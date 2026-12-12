# Detached GBA CPU loads above the mapped address window
From the project root call
`node tools/tests/detached-high-read-bus-diagnostic.js [path-to-stock-op]`.
The optional stock driver is the existing
`tools/tests/high-store-bus-mgba.c`, linked with stock mGBA **0.10.5**
(`26b7884bc25a5933960f3cdcd98bac1ae14d42e2`). Compile it with a C compiler,
the source/build include directories, and `libmgba.a -lm -lpthread -ldl`
(for a core configured with optional dependencies disabled).
Without the driver, the source-level stock model is visibly marked
as not independently run. No BIOS image or third-party game is used.
The generated cartridge is removed before the detached Java run.

| ARM/Thumb fetch corridor | Stock aligned high LDR | Java baseline |
|---|---:|---:|
| ARM, first relocation | e3a0917b | 81b9c645 |
| Thumb, first relocation | 26752675 | 81b9c645 |
| ARM, second relocation | e3a09256 | 9b52c141 |
| Thumb, second relocation | 265a265a | 9b52c141 |

Results are identical when the address's low nibble resembles EWRAM or
IWRAM. All 288 high LDR/LDRB/LDRH reads (three upper nibbles, both
register states, two layouts and four alignment lanes) use the instruction
prefetch pattern with appropriate lane extraction/rotation in stock. Java
instead aliases the same addresses into WRAM. All 96 physically mapped
controls match stock. This is not a zero-fill or a read-deny contract.
`HIGH_READ_EXPECT_STOCK=1` switches the diagnostic to exact parity mode and
requires the native oracle; it is expected to fail against this baseline.

The distinct set of prefetch words demonstrates why throwing away the high
nibble or returning a constant cannot repair reads. A production change must
first define which address modes have provable instruction-fetch provenance,
including the difference between ROM, copied executable RAM, branch/IRQ
boundaries, and recently retired DMA. This oracle does not measure those
contexts, timings, high stores, or physical silicon. It intentionally
leaves runtime unchanged.

## Straight-line code installed in work RAM
`node tools/tests/detached-high-read-wram-diagnostic.js [stock-wram-driver]`
requires a separate native driver, `tools/tests/high-read-wram-mgba.c`,
built with the same pinned core and C flags. Each constructed image
cold-installs original, three-instruction probe groups by a genuine guest
CpuSet and returns to a marker before observation. The two Thumb locations
have opposite halfword phases. The probe instructions are LDRB, LDRH, and
LDR; the latter two use aligned and unaligned addresses. The separate
model transforms the bus source by each access width/lane.

The native results cover 576 reads in IWRAM and EWRAM, of which 384 are
high addresses. With ARM the model sees the later prefetched word.
With Thumb in EWRAM it sees the later halfword twice. With Thumb in IWRAM
the 32-bit bus holds **both** successive halfwords in an order selected
by the PC's bit 1. For the two tested Thumb LDR sites, that yields
`24132563` and `256b241b`; duplicating the later halfword across both halves
fails 32 comparisons. This is one straight-line corridor, not a general
model of writes near the fetch pipeline, recent DMA, IRQ, or contention.

The AOT startup proof for this CpuSet refuses EWRAM as a code destination,
so only the 288 IWRAM comparisons include generated Java. Its 96 true
WRAM lane controls agree; the 192 high reads still falsely alias. The
EWRAM observations are native-only. No production open-bus policy is added.
