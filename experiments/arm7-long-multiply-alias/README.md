# ARM7TDMI long multiply: signed, accumulate and legal alias

Run `check.sh /path/to/mgba_libretro.so` with trusted mGBA libretro
0.10.5, ARM GNU binutils, Bash, Node.js, Python 3 and a Java 8-targeting
JDK. Set `ARM_NONE_EABI_PREFIX` or `JAVA_HOME` for alternate tools.

This original cartridge covers UMULL, SMULL, UMLAL and SMLAL, including
distinct Rs, Rs equal to RdLo and Rs equal to RdHi. Rm, RdLo and RdHi
always name three different registers. Signed extrema, unsigned top-bit
inputs, 64-bit accumulator wrap/cancellation, predicated execution and
non-flag-setting variants are included.

All 288 operations are compared across actual cartridge-mapped mGBA,
detached Java (empty profile, no ROM), and a Python arbitrary-precision
expression reduced modulo 2^64. The fixture records both result words,
both non-destination registers, and full CPSR. An executed S variant
checks N/Z and the non-arithmetic CPSR bits; ARM7TDMI's C/V values for
that form are unspecified and printed only as observations. Both C/V and
all other CPSR bits are asserted for non-S or skipped variants.

Reference: Arm's [ARM7TDMI Data Sheet, ARM DDI 0029E,
§4.8](https://device.report/m/b1e5549001761015477873cfd81075e1726cb85bf64a898d278385d1de8f26de)
(vendor document, mirrored). This fixture does not claim multiply timing,
illegal alias behavior, or physical-hardware testing.
