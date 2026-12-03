# ARM7TDMI unaligned RAM-store differential

Run `check.sh /path/to/mgba_libretro.so` with ARM GNU binutils, Bash,
Node.js, Python 3 and a Java 8-targeting JDK. The oracle uses pinned
mGBA libretro 0.10.5. Set `ARM_NONE_EABI_PREFIX` if needed.

This original synthetic cartridge compares ARM and Thumb register-offset
STRH/STR at each offset 0–7 in EWRAM and IWRAM and one mirror of each.
For every store it resets four words with distinct bytes. The guest reads
the destination through its canonical address, checking both overwritten
lanes and neighboring canaries. It records 512 words in total.

The expected result aligns a halfword destination down to the nearest
2-byte boundary or a word destination down to its nearest 4-byte boundary
without rotating the source. Both the mGBA oracle and detached Java with
the empty profile must match all 512 words. The harness removes the
synthetic input before running Java. It does not compare CPSR, timing,
MMIO, block transfers, pre/post-indexed writeback, or physical hardware.
