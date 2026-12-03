# Elementary timing differential, opt-in

Run `bash experiments/elementary-timing/check.sh /path/to/trusted/mgba_libretro.so`
with the ARM GNU binutils, Node, Python 3, GNU timeout and a JDK. Set
`ARM_NONE_EABI_PREFIX` and `JAVA_HOME` if needed. The measured reference was
mGBA 0.10.5. This experiment is neither a release gate nor a claim of timing
accuracy on physical hardware.

The script builds original synthetic ARM7TDMI programs. The programs measure
guest Timer 0 at divide-by-one and report completion, sampled data and the
execution region to ordinary guest RAM. The IWRAM variants use a regular
table-driven BIOS copy and execute at the destination in mGBA; the detached
Java side executes the automatically verified AOT bank with no external
entry-seed profile. The checker requires IWRAM fetch instrumentation and
checks the run-time PC-region marker on both sides. Java starts with zero
cartridge bytes after removal of the test ROM.

Each pair changes only the monitored input or branch encoding inside the
timed sequence. WAITCNT is 0x14, with prefetch off. Repeated instructions are
unrolled so no loop-branch timing contaminates the memory comparisons.

- Sixteen aligned word loads, with code in Game Pak: EWRAM data costs 80
  reference ticks more than IWRAM data for either ISA; fetch-only Java reports
  no difference.
- Sixteen byte loads/stores, with code in IWRAM: EWRAM data costs 32 reference
  ticks more than IWRAM data for either ISA; Java reports no difference.
- Sixteen conditional branches that target the physical next instruction:
  changing their predicate outcome (taken vs skipped) costs 160 ARM or 96
  Thumb reference ticks in Game Pak, and 32 ticks in IWRAM in both modes.
  Java reports no difference; the addresses and widths of the instructions
  actually executed are unchanged.
- Skipping a dead NOP at each taken branch instead of targeting the next
  instruction does not further change the reference. Java charges an extra
  32 ticks in Game Pak because its next-address heuristic sees a discontinuity;
  Java reports no such increment in IWRAM.

The deltas support charging actual memory events by effective address, access
width and direction, and refill by the actual branch outcome plus destination
bus context, not by PC discontinuity alone. They do not justify adding a
constant per instruction or adding a full refill on top of the existing
nonsequential-next-address charge. The guard does not model prefetch,
unaligned reads, multi-transfer operations, DMA/IRQ interleaving, arbitrary
WAITCNT, or cumulative effects in games. No product source is edited.
