Synthetic ARMv4T exception returns specifically into Thumb via the restored
SPSR.T bit: MOVS PC starts at a word boundary; LDMIA with PC at the second
halfword of a word. Both try saved PC bit 0 clear and set. A poison branch
at the wrong halfword in LDM cases skips the Thumb-only high-register move,
so an incorrect alignment cannot satisfy the result. An aligned Thumb BX PC
then enters the observer, which checks banked SP/LR/r8, restored flags and
I/F masks, and LDM load plus writeback. Separate runtime-dead literal BX
veneers expose the intended Thumb targets to static discovery.

Run `./check.sh /path/to/pinned/mgba_libretro.so`. Independent expectations,
stock 0.10.5 (26b7884), and cold Java after deletion of the generated ROM
agree. This does not test real exception entry, arbitrary auto-discovery,
unaligned BX PC, interrupt scheduling, or hardware cycle accuracy.
