# Compiler-generated switch holdout
This original freestanding fixture forces a dense switch to produce eight distinct RAM side effects. The harness runs all eight cases and four out-of-range inputs, including negative values, against independent expected results in mGBA and detached Java. It deletes the ROM before running Java.

Run `MGBA_CORE=/path/to/mgba_libretro.so ./check.sh /path/to/arm-none-eabi-gcc /path/to/clang [/path/to/zig]`. Set `ARM_NONE_EABI_PREFIX` for GNU binutils and `JAVA_HOME` for a Java 8+ target compiler (JDK 9+ host). The runner disassembles every variant so that a compiler choosing a branch chain is not misclassified as a jump-table coverage win. It exits nonzero for regressions even when other variants pass.

Observed after bounded PC-relative Thumb lowering: GCC 14.2.1 and Clang 19.1.7 at `-O2`, Zig 0.14.1 at `ReleaseSmall` and `ReleaseFast`, all targeting ARM7TDMI. mGBA 0.10.5 passes all eight executions:

| Frontend and mode | Table lowering | Detached Java |
|---|---|---|
| GCC ARM | Unsigned byte offset and scaled PC addition | Fails on table load |
| GCC Thumb | Absolute word target and Thumb PC move | Passes |
| Clang ARM | Absolute word target loaded into PC | Fails on table load |
| Clang Thumb | Unsigned byte offset and Thumb PC addition | Passes |
| Zig ARM (both) | Absolute word target loaded into PC | Both fail on table load |
| Zig Thumb (both) | Unsigned byte offset and Thumb PC addition | Both pass |

The eight builds produce only five distinct ROM hashes: both Zig ARM builds match Clang ARM byte for byte, and Zig Thumb `ReleaseFast` matches Clang Thumb. Zig Thumb `ReleaseSmall` is a distinct layout and inserts a NOP between the unsigned bound check and the PC-relative address calculation. Treat shared code generation as corroboration, not extra forms of support.

A shared fix needs to prove the index bound on the path to the load, table base and entry width, and the target mode/base/scale. Discovering targets is separate from retaining the proven entries as translated data. An unresolved target or unproven range must remain explicit. This is not a runtime ROM fallback, compatibility percentage, or Android game test.

Set `GBA2APK_SWITCH_LABEL_BIAS=33` with GCC and Clang to exercise cases 33–40 (and their neighboring defaults). Both ARM executables subtract 33 before the unsigned range check. Clang additionally uses a different register for the checked selector and the result. Each of the four shifted variants matched the mGBA oracle; detached Thumb passed for both compilers, while baseline ARM still lacked the table load.

To check that a change behind an experimental flag does not change normal output, run
`./compare-default.sh /path/to/before/tools/recompiler.js /path/to/after/tools/recompiler.js your-fixture.gba ...`.
It uses both compiler versions' empty profiles, compares the generated Java directory and audit byte for byte, and does not run the ROM or keep generated output. The block budget is 12,000 by default and can be set with `GBA_BLOCK_BUDGET`; a match at the budget is not full translation coverage.
