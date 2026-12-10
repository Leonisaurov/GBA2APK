# Thumb PUSH/POP to PC: stacked target bit zero on ARM7TDMI

Run `check.sh /path/to/mgba_libretro.so` with trusted mGBA libretro
0.10.5, ARM GNU binutils, Bash, Node.js, Python 3, and a Java 8-targeting JDK.
Set `ARM_NONE_EABI_PREFIX` or `JAVA_HOME` for alternate tools.

The original guest executes `PUSH {r1,r3,lr}`, verifies the saved words,
deliberately changes both source registers, then restores with
`POP {r1,r3,pc}`. The stacked destination is at byte offset two of a
word and has bit zero set in one case and clear in the other. Both cases
must continue in Thumb (in contrast to BX, the stacked bit is not a
mode selector for this ARM7TDMI instruction). A real conditional
Thumb edge retains the destination for translation but cannot be taken
in the fixture (N is zero); changed SP and restored registers confirm
that the target executed through POP.

All 24 recorded words must match mGBA, empty-profile detached Java and
independent stack/symbol expectations. They capture stack adjustment,
the pushed return address, restored r1/r3, the target Thumb PC,
canaries above and below the stack window, and full CPSR following the
return to ARM. The synthetic cartridge is removed before invoking Java.
This does not cover stack faults, empty-list encodings, return timing,
arbitrary target discovery, or physical hardware.
