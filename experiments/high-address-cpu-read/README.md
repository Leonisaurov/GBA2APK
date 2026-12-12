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

The older IWRAM-only CpuSet audit admitted none of the four EWRAM
banks exercised here (use `CPUSET_EWRAM_BASELINE=1` with that compiler).
The canonical EWRAM extension admits those four proven banks with the
established `--irq-bootstrap` path, alongside the four IWRAM controls.
Admission still requires the exact declarative Thumb caller, matching live
source/destination/count and LR, an aligned nonoverlapping source,
known instructions, typed disjoint literals, and a <=8 KiB extent
within physical RAM. Mirrors as installation destinations, crossing a
physical extent, misalignment and non-work-RAM targets are rejected.

Each detached bank executes the same route after a real guest SWI,
keeps an in-bank literal as data, and preserves an adjacent canary.
It rejects execution before installation and does not expose opcode
bytes as data. A later word store through a physical mirror changes the
next result in stock mGBA, while Java revokes rather than running its
stale translation. This succeeds in all eight banks. Of 576 paired
ordinary probes, 192 mapped reads agree; the remaining 384 high reads
retain the known limitation (or fail with exact PC/location when strict
diagnostics are on). This is a code-installation improvement, not an
open-bus correction.

## The preceding DMA can override the same ROM fetch corridor
`node tools/tests/detached-high-read-dma-diagnostic.js [stock-dma-driver]`
uses `tools/tests/high-read-dma-mgba.c` with the same pinned stock core.
One contiguous program writes DMA3 CNT and performs an aligned high
word LDR after zero to seven NOPs; it does not reset PC or fill the
prefetch between the program's operations. Both test layouts exercise
ARM and Thumb and a 16- or 32-bit transfer in opposite WRAM directions.
CPU IRQ delivery remains masked, but the IF request is checked.

128 native/Java pairs preserve the same payload and IF. However:
- All 8 active, gap-zero native cases use the **last DMA bus word**.
  With source `59ac7e16`, the 16-bit transfer produces `7e167e16`
  and the 32-bit transfer produces `59ac7e16`.
- The remaining 120 native cases use the **instruction prefetch**.
  This includes each identical native load PC with DMA disabled
  (ARM `e3a07049`, Thumb `27492749`) and each active but delayed case.
- All 128 Java baseline loads wrongly return the `c4a13e57` marker in
  mapped WRAM even though they performed or inhibited DMA correctly.

The native receipt records the reference core's DMA PC for corroboration;
it does not supply an expected loaded word. The observed bus override
correlates with native architectural PC minus that receipt equaling one
instruction width. This is **not** a general rule over a source
instruction count or an elapsed block charge.

A CPU-load lowering that attaches just static prefetch metadata to a
translated site is therefore insufficient. First prove a specific fetch
corridor and memory residency, then either prove a live DMA/bus override
impossible or preserve an event and ownership receipt that records the
last driving value, guest progress, mode, and invalidation across returns,
IRQ and restore. Existing Java immediate DMA completion within a translated
block does not establish the native resume PC, and latched data alone does
not say whether that bus source is live at a load. Unknown context must
remain distinct from a proved value; zero or a frozen prefetch constant
would fail the same-site paired test. Runtime intentionally unchanged.

## Opt-in fail-closed Java diagnostic
Add `--strict-high-cpu-reads` to a `--java-dir --no-cartridge --audit`
invocation. This mode traps emitted standard Java CPU read helpers at a
32-bit address greater than `0x0fffffff` before a false alias is returned;
the exception includes instruction set, PC, address and access width.
It never substitutes zero, opcodes, or a DMA word. Mapped reads still
use the same Java lane/rotation/sign-extension helpers.
The audit records `highCpuReads.mode = "fail-closed"` with the scope.
The normal build does not emit these guards. This is a testing mode,
not a general hardware model. DMA, BIOS and directly specialized runtime
calls are outside the scope.

Emitted ARM `jblock` loads preflight each word in actual transfer order,
including an empty-list PC load. If a later word crosses the boundary,
the refusal identifies that word and happens before loading any register,
writeback or exception return. False predicates do not read; stores are
unchanged. Generated Java without the option still uses the normal path.
`node tools/tests/detached-high-read-arm-block.js` exercises two relocated
sets of all four addressing modes, aligned/unaligned mapped controls, late
crossings, exception return, the user-bank form and the empty register list.
These are diagnostic checks, not open-bus parity.
Conflicting experimental checkpoint/scoped execution options are refused.

Set `HIGH_READ_STRICT=1` when running the three diagnostics above to
assert the exact failures (and mapped controls); without it they still
document the default translation and stock behavior. The DMA case
specifically asserts that completed destination writes and IF stay intact
even when the subsequent CPU load is refused.
