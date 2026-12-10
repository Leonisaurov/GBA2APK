# Bounded executable-bank installer dataflow audit

Run `bash experiments/ram-epoch-dataflow/check.sh CLANG` with Node,
Python, and GNU ARM binutils (`ARM_NONE_EABI_PREFIX` when non-default).
Two genuinely assembled caller shapes consume actual C/Clang donors:
the original r9/r0,r2,r5/r12 shape, and a shifted installer with
reordered literal definitions, r10/r3,r6,r7/r11, transposed argument
and entry production, and a different IWRAM window. Each shape is
tested with both a second Thumb donor and an ARM replacement.

The audit follows the bounded reset path. It derives the four
reaching definitions from literal loads, models ARM STM ascending
register order to recover SAD/DAD/CNT and the MMIO base, then finds
the actual BX target register and its literal definition. It rejects
missing/duplicate definitions, altered caller/ISA, swapped
source/count operands, and conditional alternate entry into the
middle of a corridor. Installer output contains typed operand
definitions, site, tagged call, continuation, and canonical digest.
Donor proof remains closed ALU+BX LR (with zero padding). No ROM
addresses, specific operand registers, or IWRAM slot are selected by
the verifier; boot/shapes and calling convention remain deliberately
bounded. This is not general instruction relocation or a CFG merge
proof: any unknown branch in the path is rejected, never followed by
speculation. No output is wired into production lowering, Factory,
or Java runtime; no emulator or game playback is invoked.
