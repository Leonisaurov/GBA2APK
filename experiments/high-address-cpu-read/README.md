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
