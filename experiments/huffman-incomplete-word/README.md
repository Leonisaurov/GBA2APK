# Huffman output shorter than a BIOS word

```sh
bash experiments/huffman-incomplete-word/check.sh /trusted/mgba_libretro.so
```

Runs one original ARM SWI 0x13 fixture. Its declared output length is
three bytes; the two-leaf tree supplies alternating `0x15,0x63`. mGBA
0.10.5 writes a full word `0x63156315` and advances destination R1 by
four. The fourth byte is **decoded**, not zero-filled. Both adjacent
words stay unchanged; R0 advances over the one source word. The same
resource is not lowered by the stock compiler. An in-memory inspection
with only header size changed from three to four proves the tree,
bitstream and canonical destination otherwise qualify.

The static Huffman lowerer and Java's attached Huffman handler restrict
length to a whole number of words. This is a real gap relative to this
mGBA HLE fixture, but not yet evidence for a production change: a width
bound must cover the rounded store, sufficient symbols must be provable,
and physical-BIOS behavior has not been established. GBATEK documents
32-bit stores and recommends padding. It does not prove the exact
fourth decoded byte or cursor behavior for every input.

Existing RLE-to-VRAM SWI 0x15 fixtures already include a declared
five-byte stream at an aligned destination; tests expect complete
halfwords, no store for the unmatched byte, then padding to the word
boundary. The odd destination is separately prevented by the existing
halfword alignment guard. Those RLE behaviors are not generalized from
the Huffman fixture and are not rerun by this check.

## Reproducible 30-case follow-up

```sh
python3 experiments/huffman-incomplete-word/check-matrix.py \
  /trusted/mgba_libretro.so --llvm-bin /path/to/llvm/bin
```

Requires Python 3, Node, LLVM's ARM assembler via clang, ld.lld, llvm-nm,
llvm-objcopy, and an explicitly supplied trusted mGBA libretro core. The
fixtures are assembled into a temporary directory and removed. A 4/8-bit
× length remainder 1/2/3 × short/long output × ARM/Thumb matrix checks
short and longer resources, with different ROM locations and with EWRAM
and IWRAM destinations. Six additional 3-bit-code cases use streams
where the **declared** length fits in one input word but decoding through
the rounded output length requires a second source word. Both 4- and
8-bit modes and both CPU entry modes are represented in this refill
subset. The test verifies every resulting word against a fixed-depth
code oracle independent of the lowerer, nonzero decoded bytes beyond
the declared length, both adjacent guards, and exact source/destination
cursors from guest execution.

Each case also inspects an otherwise identical aligned-length control
and refuses a truncated consumed word and malformed tree. Multiword
controls test that a destination spanning the end of canonical WRAM is
refused. Eight detached stock CLI builds verify that remainder assets are
not emitted. Observed against mGBA libretro 0.11.0 HLE; no second BIOS
implementation or physical hardware was exercised, and no production
semantics are changed.

## Optional independent HLE cross-check (VBA-M)

Pass `--vbam-libretro /trusted/vbam_libretro.so` to the same matrix command.
The harness does not download cores or BIOS files. It supplies no BIOS,
explicitly disables the VBA-M external BIOS option, and reads the guest's
authored completion witness from the core's EWRAM rather than assuming a
shared save-state format.

Observed with mGBA 0.11.0 and VBA-M 2.1.3 (115defb; official Libretro
Linux x86-64 build, SHA-256
`156dee1827dee4c36b8f88ab9ef6a9918b1e4e89a62195a4228fe0b1b982e31c`).
Both HLEs write the same rounded output and preserve both adjacent guard
words in every matrix case. In six refill cases, flipping **only** the
second input word changes only bytes beyond the declared output length in
both emulators. Four shorter controls do not change, since their symbols
fit within the first input word. This proves the second word contributes
to the stored tail in those six cases, not that either implementation has
no unused speculative reads.

The HLEs **disagree on guest registers**: mGBA advances R0 over the
consumed input and R1 over the rounded output; VBA-M leaves both registers
unchanged in these fixtures. Compare the
[VBA-M Huffman handler](https://github.com/libretro/vbam-libretro/blob/115defb3a318/src/gba/bios.cpp),
which keeps cursors local. This is still not a physical-BIOS ABI oracle;
do not choose one register behavior, infer an exact physical read trace,
or enable production lowering from the agreement on stored bytes.
