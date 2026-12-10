# Actual staged Factory compiler: heap LZ77

```sh
bash experiments/heap-lz77-rhino/check.sh /trusted/babel.js /trusted/rhino.jar
```

The driver verifies the Factory pins and runs the complete staged recompiler
in Rhino (-1, ES6) with an instrumented Java ROM/files bridge, against the
ordinary detached arguments supplied by Factory's own shim. It compares
all emitted Java bytes against CLI Node for direct and queued matching
owners, malformed first back-reference and a severed source producer.

The input buffers are generated from repository-owned synthetic fixtures.
After deleting those buffers, the JVM runs the Rhino-emitted Java through
the normal Game runtime. Positive assets cover overlapping distances 1
and 3, destination limits, null allocation, scoped headers, and both
write canaries. The negative assets must not grant their rejected source.

## One-byte WRAM output

Only the heap resource decoder for a proved byte-output SWI 0x11 admits
length one. Generic graphics LZ77/RLE and VRAM halfword paths retain their
prior size rules. Direct and queued tests exercise both canaries, allocator
length and null allocation, end-of-WRAM/misaligned/VRAM rejection, and
unreadable encoded padding. First-back-reference and missing-literal inputs
remain rejected.

An optional third argument supplies a trusted mGBA libretro core; with GNU
ARM binutils available, the runner builds an original ARM BIOS witness and
checks one literal byte between two canaries in mGBA HLE. This is not a
physical BIOS, Android, or production device claim.
