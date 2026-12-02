# Diagnostic: CRT copy of a literal-free ARM leaf
This source-only experiment assembles seven original, tiny ROMs in a temporary
directory. Nothing is persisted or supplied to the JVM at runtime. It
describes the current admission boundary; it is not enabled by the quick
suite and does not certify any game.

Run with a compatible GNU ARM assembler:

```sh
ARM_TOOLCHAIN_PREFIX=arm-none-eabi- \
  bash experiments/crt-all-code-arm-leaf/check.sh .
```

Pass a second argument pointing to an mGBA libretro core to verify the
positive rendered sentinel in the early, late, safe-prep and live-r0 reference cases.
The sentinel checks both copied words; the live-r0 case also checks that the
last load's full value reaches the caller before it can be overwritten.

| Case | What the fixture distinguishes |
| --- | --- |
| late | A genuine Thumb LDR/BL/BX launcher beyond the legacy scan window reaches a fully proved, literal-free ARM RAM leaf. |
| early | Moving the same launcher into the legacy scan finds a root, but the all-code bank still fails the legacy last-literal requirement. |
| observe | The copy caller uses its final r0 before a kill. A proposal that does not preserve the full register must **not** admit it, even if no IRQ is pending. |
| safe-prep / clobber | A separately decoded argument shift may not change the launcher register. |
| bad-edge | Loading the right destination is not sufficient; the veneer branches through the wrong register. |
| bad-arm | An indirect exit inside the bank lacks destination proof. |

The inspection inputs are deliberately fixture-specific. The reusable
`diagnoseLiteralFreeArmWordBanks` helper requires candidate Thumb instruction
starts from prior control-flow discovery, not seed addresses from a profile or
a whole-ROM data scan. It checks all three installer literals, the exact
word-copy loop, a distinct launcher literal and BX veneer, and the complete
local ARM code. It does not authenticate the caller's reachability evidence,
bind installation and launch at runtime, expose an opcode as data, or return
an admitted plan. Every result has `admitted:false` and requires a terminal
r0 proof, even where the fixture knows an unconditional overwrite exists.
The CLI reports only counts and obligations in `literalFreeArmCrt` when
`--no-cartridge --typed-crt --audit` is used. The fixture verifies that
enabling audit produces byte-identical Java and does not add a RAM dispatch
entry. The current normal
cartridge-free pipeline also fails the late fixture at the first original
copy load rather than executing its RAM leaf.

## Future admission property
Separate proof that the whole bank is ARM code from proof that the call is
allowed. A bounded, reachable Thumb literal/BL/BX witness must target the
canonical bank entry, with no external or indirect effects unless separately
proved. A literal-free bank cannot borrow the legacy terminal-data rule:
either preserve the exact terminal r0 at every observable point without
making opcodes readable as data, or prove it remains opaque until an
unconditional overwrite. A live-r0 case must fail closed unless it preserves
the existing observation. An IRQ-masked condition alone is insufficient:
DMA, block/word observers, checkpoints and frame boundaries can expose
state. Do not widen the scan indiscriminately or infer these conditions from
the bank's location. This is independent of any earlier unsupported CRT data
copy.
