# Compiler-generated switch holdout
This original freestanding fixture forces a dense switch to produce eight distinct RAM side effects. The harness runs all eight cases and four out-of-range inputs, including negative values, against independent expected results in mGBA and detached Java. It deletes the ROM before running Java.

Run `MGBA_CORE=/path/to/mgba_libretro.so ./check.sh /path/to/arm-none-eabi-gcc /path/to/clang`. Set `ARM_NONE_EABI_PREFIX` for GNU binutils and `JAVA_HOME` for a Java 8+ target compiler (JDK 9+ host). The runner disassembles every variant so that a compiler choosing a branch chain is not misclassified as a jump-table coverage win. It exits nonzero for regressions even when other variants pass.

Initial observation (GCC 14.2.1 and Clang 19.1.7, ARM7TDMI, `-O2`; mGBA 0.10.5 passes all four):

| Frontend and mode | Table lowering | Detached Java |
|---|---|---|
| GCC ARM | Unsigned byte offset and scaled PC addition | Fails on table load |
| GCC Thumb | Absolute word target and Thumb PC move | Passes |
| Clang ARM | Absolute word target loaded into PC | Fails on table load |
| Clang Thumb | Unsigned byte offset and Thumb PC addition | Fails on table load |

A shared fix needs to prove the index bound on the path to the load, table base and entry width, and the target mode/base/scale. Discovering targets is separate from retaining the proven entries as translated data. An unresolved target or unproven range must remain explicit. This is not a runtime ROM fallback, compatibility percentage, or Android game test.
