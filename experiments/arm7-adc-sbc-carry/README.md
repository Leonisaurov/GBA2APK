# ARM7TDMI ADC/SBC with carry and overflow

Run `check.sh /path/to/mgba_libretro.so` with trusted mGBA libretro
0.10.5, ARM GNU binutils, Bash, Node.js, Python 3 and a Java 8-targeting
JDK. Set `ARM_NONE_EABI_PREFIX` or `JAVA_HOME` for alternate tools.

The original synthetic cartridge probes signed/unsigned boundaries around
0x7fffffff, 0x80000000 and 0xffffffff. ARM rows use RRX and register ROR/LSR
(including shift counts 0, 31, 32, 33 and 255), so the shifter can see or
produce a carry distinct from the original CPSR input that ADC/SBC consumes.
It also runs no-S ARM variants and false EQ/NE variants; these must preserve
full CPSR, and a false predicate must preserve the destination as well.
Thumb ADC/SBC rows run through original BX veneers to capture CPSR in ARM.

All 240 result/CPSR words of the 120 cases must match the cartridge-mapped
mGBA reference, empty-profile Java without a runtime ROM, and independent
Python signed/unsigned arithmetic. This is not an instruction-timing test
and does not cover every addressing form, exception, or physical hardware.
