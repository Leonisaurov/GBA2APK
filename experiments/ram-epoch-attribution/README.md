# Exact per-installer executable IWRAM attribution (audit only)

`bash experiments/ram-epoch-attribution/check.sh CLANG` uses Node, Clang's
ARM7TDMI C code generation and GNU Arm Embedded binutils (set
`ARM_NONE_EABI_PREFIX` if necessary). It builds existing original holdout
sources in a disposable directory and never runs a game/emulator.

The verifier starts at the actual ARM reset vector and follows a bounded
straight-line path to a terminal self-loop. It admits a narrow scaffold
(known stack setup, at most 4 KiB offsets from a proved EWRAM base for
result stores, and safe register operations), exact positive-count
DMA3 immediate STMIA with no writeback, and a literal-fed linked BX.
Each decoded installer supplies its own tagged entry to the existing
donor classifier, never the global RAM-export list. Closed donor
functions are restricted to straight-line register ALU and BX LR, with
only zero pad outside reachable instructions. Control, copy width/count,
source, destination, decoded entry and return site are recorded. The
compiler input donor bytes are hashed, not emitted as runtime data.
The ordered image digest identifies this audit image; the installer
digest separately binds the exact installer proof. This is not a
runtime authorization, deployed codec or authenticity signature.

The original controls include two Thumb donors at one address and an
ARM replacement of the second Thumb donor at that same physical
address. The tests also feed an unrelated opposite-ISA decoy literal,
direct bypass, altered entry ISA, dropped literal load, zero count and
repeat-bit mutation. Both accepted fixtures remain refused by the
existing product overlap gate. No production module, Factory file,
game executable, generated asset, or dispatch behavior is changed.

The general follow-on is CFG-based producer slices and call-site
ownership beyond the reset corridor, keeping unresolved paths closed;
then independently version compiler-emitted semantics and pair runtime
identity with exact completed install and overlap invalidation. This
audit does not prove asynchronous DMA/IRQ behavior or general register
allocation and does not enable an interpreter or legacy fallback.
