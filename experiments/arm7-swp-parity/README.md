# ARM7TDMI SWP/SWPB differential

Run `check.sh /path/to/mgba_libretro.so` with trusted mGBA libretro
0.10.5, ARM GNU binutils, Bash, Node.js, Python 3, and a Java 8-targeting
JDK. Set `ARM_NONE_EABI_PREFIX` or `JAVA_HOME` for alternate tools.

This original cartridge tests word and byte swaps at offsets 0–7 in
EWRAM and IWRAM, and one mirror of each. It covers distinct source and
destination registers, the legal same-register source/destination alias
with a separate base, an EQ-false word swap, and an NE-true byte swap.
The assembly seeds full CPSR and distinct canaries for each case. It then
records the returned value, full CPSR and four canonical RAM words.

All 1,152 recorded words for 192 operations must match mGBA,
empty-profile detached Java (the fixture ROM is removed before execution),
and independent arithmetic expectations. The oracle checks that the
reference executes with the cartridge mapped. This does not exercise
unpredictable base-register aliases, DMA/IRQ interleaving, atomic bus
contention, MMIO, transfer timing, or physical hardware.
