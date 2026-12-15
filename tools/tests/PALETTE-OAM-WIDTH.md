# Palette and OAM mirrored bus accesses

Run `bash tools/tests/check-palette-oam-width-mgba.sh MGBA_SRC MGBA_STATIC_BUILD`.
The fixture generates two relocated, synthetic carts from fixed original ARM
and Thumb instructions, and runs both stock mGBA and generated Java. Before
Java compiles, it deletes the fixture cart and checks that the translator's
audit has no missing static edges, unresolved indirect edges, external direct
edges or unlowered sites. Java starts with no ROM bytes.

The test treats each 1 KiB aperture as a mirror of its own physical bank.
Its separate byte-array model checks palette byte duplication, ignored OAM
byte stores, aligned halfword/word stores, rotated unaligned loads, and the
untouched word immediately after the one being tested (including where that
guard wraps around the mirror). Addresses include the two palette halves,
leading and trailing words, close mirrors and far mirrors through the final
word of each bus region.

Each engine emits 960 rows, with three observations per row: guest load,
canonical word after write, and guard word. Stock reference is mGBA
[`26b7884`](https://github.com/mgba-emu/mgba/blob/26b7884bc25a5933960f3cdcd98bac1ae14d42e2/src/gba/memory.c).
Forced blank is used deliberately: this checks resource-memory semantics,
not rendering, visible access contention, DMA, or physical hardware.
