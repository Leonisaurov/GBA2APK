# ARM7TDMI BX interworking differential

Run `check.sh /path/to/mgba_libretro.so` with trusted mGBA libretro
0.10.5, ARM GNU binutils, Bash, Node.js, Python 3, and a Java 8-targeting
JDK. Set `ARM_NONE_EABI_PREFIX` or `JAVA_HOME` for alternate tools.

This original cartridge uses only literal- or veneer-proved destinations.
It covers ARM -> Thumb (pointer low bits 01 and 11), Thumb -> ARM via LR,
Thumb -> Thumb via a literal-fed register veneer, that veneer -> ARM via an
explicit register, and an aligned ARM -> ARM branch. ARM EQ/NE BX predicate
effects are distinguished by markers; Thumb conditions prove the N/C/Z
values survive the mode changes. The guest captures full CPSR after
returning to ARM and mode-specific PC-derived values at labeled sites.

The 12 recorded words match cartridge-mapped mGBA, detached empty-profile
Java, and independent symbol-derived PC values (ARM +8, Thumb +4).
The test verifies that the linked Thumb and ARM addresses use the stated
even/halfword alignments. The input is removed before Java runs.

The bit pattern 10 is deliberately excluded: an ARM-state BX with that
non-word-aligned target is unpredictable, not an architectural permission
to round down. See Arm's [ARM Architecture Reference Manual DDI 0100D,
§A4.1.10](https://stuff.mit.edu/afs/sipb/contrib/doc/specs/ic/cpu/arm/DUI0100D_ARMARM.pdf#page=117).
This is not a proof of arbitrary computed destinations, timing, exception
interworking, or physical-hardware parity.
