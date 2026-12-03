# 2048 Zig 1.0: ARM startup .data copy, not an installed-code witness

Input: [author release 1.0](https://github.com/jonot-cyber/2048-zig/releases/tag/1.0), tag commit `993cc60fd0f4699bee5dfd9c9e032013e72fde3d`, asset `2048.gba`, 29,580 bytes, SHA-256 `e18972a528ee210212a100a77bbd10b606487d67d2dcd4ccf0b6cee762c66dd7`. [Startup assembly](https://github.com/jonot-cyber/2048-zig/blob/993cc60fd0f4699bee5dfd9c9e032013e72fde3d/src/start.s) names DATA, IWRAM and EWRAM calls in order. The [linker script](https://github.com/jonot-cyber/2048-zig/blob/993cc60fd0f4699bee5dfd9c9e032013e72fde3d/src/link.ld) assigns the first to writable initialized `.data` (LMA ROM, VMA IWRAM; only data subsections), and handles optionally mixed `.iwram` / `.ewram` as distinct sections. Static decoding of the released binary matches that startup shape. The first tuple is source `08006630`, destination `030003e0`, length `0xd5c`; the other two calls have zero size. Final main transfer is to a Thumb entry in ROM, not in the copy. This proves ordinary section initialization as linked, not whether the data includes callback values or how all consumers use them. No executable entry in the row is proved.

Observed at GBA2APK `29c495d9acf9eec9b5615e327ad1890fe9ba66d3`: run its standard `java/probe-detached.sh` with `RECOMP_BLOCKS=4500`, `NODE_OPTIONS=--max-old-space-size=512`, and Java 21 `-Xmx384m -XX:ActiveProcessorCount=1`; profile empty and detached, no extra diagnostics. Translation and javac succeeded (395 blocks, 4 code classes, 281 literal lowerings; budget not reached). The 0B JVM reached DETACHED_READY but refused the first unlowered word read before FRAME 1. Audit `typedCrtGroups=0`, `staticRamCode.transfers=[]`, `staticRamData.partialCopies=[]`, `gnuStartupWordCopies.rows=[]`. No mGBA replay, input, Android or hardware result from this probe. The author's physical boot warning is separate.

The linked ARM helper masks off the low two bits of size, calculates the exclusive source end, and checks equality before loading. The source cursor is post-incremented by 4; the destination starts biased by -4 and is pre-incremented with writeback by 4, so the first write is at the original destination. These are ascending contiguous word/load-write pairs, not a descending or four-lane byte copy. In this invocation both bases and end are word-aligned; source and destination are distinct non-overlapping canonical cartridge/IWRAM spans, with no arithmetic wrap; exactly 855 little-endian words. The helper itself does not validate physical range/alignment and is not memmove. A guard must retain original little-endian word semantics, reject aliases/misalignment/overflow/malformed overlaps and unproved consumers, and preserve the original per-iteration write/flags/writeback and zero-length path. The existing GNU Thumb helper has its own two-stage startup proof, word LDM/STM sequence and size rule; this ARM pattern must not borrow its admission. A safe next witness is an original ARM fixture with this cursor behavior, distinct data/code use, zero/remainder sizes, alignment, relocs and rejection controls, not a title or fixed-PC special case. No payload bytes or generated Java are included here.

A later Node-only probe at the same file SHA (detached, same 4500 cap and
standard profile/flags) directly ran the new compiler audit. It reported the
3420-byte range and both zero-length ranges as exact ARM post-read/pre-write
candidates with unproved ownership; no typed initialization or installation
was added. The generated Java tree remained byte-for-byte equal to the
earlier probe. No new Java build, frame, or input test was required.

An independent receipt reconstruction from the earlier generated Java
matched the launcher LR−4 against the binary BL target for all three
calls. Removing those direct edges leaves no candidates. This is a
cross-check of the direct compiler audit above, not a substitute for it.

At a later use, emitted callers load two words from a ROM pair: a
context pointer to the beginning of .data and a callback passed to an
indirect Thumb BX veneer. The context, output buffer and bounded length
are distinct operands. The
[author source](https://github.com/jonot-cyber/2048-zig/blob/993cc60fd0f4699bee5dfd9c9e032013e72fde3d/src/main.zig)
has a mutable PRNG and a Random interface, consistent with this use;
this does not establish its ABI, the linked callback, the initial state
or the exact context extent. Those remain unproved, including the width
and offset of the first field read through the callback.
