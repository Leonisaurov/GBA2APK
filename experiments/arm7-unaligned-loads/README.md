# ARM7TDMI unaligned RAM-load differential

Run `check.sh /path/to/mgba_libretro.so` with ARM GNU binutils, Bash,
Node.js, Python 3 and a Java 8-targeting JDK. The oracle uses pinned
mGBA libretro 0.10.5 and its serialized CPU and guest RAM state.
Set `ARM_NONE_EABI_PREFIX` for alternate tool locations.

The original synthetic cartridge runs ARM immediate-offset and Thumb
register-offset LDRB/LDRSB/LDRH/LDRSH/LDR over offsets 0–7, against
EWRAM, IWRAM and one mirror of each. The data distinguishes all lanes
and includes positive and negative byte and halfword values.
Odd signed halfword loads sign-extend the addressed byte; odd unsigned
halfwords rotate the physically aligned value.

All 320 result words must match between mGBA, detached Java with the empty
profile, and independent arithmetic expectations. The synthetic input is
padded past 256 KiB to avoid mGBA's multiboot heuristic; its cartridge PC
is checked. The harness removes the input before running Java.
This does not verify timing, MMIO, or physical-hardware equivalence.
