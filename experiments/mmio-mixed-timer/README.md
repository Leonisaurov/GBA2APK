# Mixed MMIO prefix and Thumb Timer0 tail

This synthetic, source-only witness covers a separate opt-in,
`--irq-mixed-timer-prefix`, used with `--irq-timer-mmio-boundaries`.
It does not change either default translation or the older timer opt-in. The fixture writes a sound register and the source register of
a disabled DMA channel, then reloads a canonical Timer0 pointer from a literal.
It writes Timer0 reload/control as halfwords, runs ten Thumb SUBS instructions,
then enables Timer1. The Timer0 IRQ records whether Timer1 had already been
enabled and reads NZCV from SPSR. The main guest reads NZCV again after return.

Run from any working directory:

```sh
/path/to/GBA2APK/experiments/mmio-mixed-timer/check.sh /path/to/mgba_libretro.so
```

Requires Bash, Node.js, Python 3, Java 8-targeting javac, and ARM GNU binutils.
Set `ARM_NONE_EABI_PREFIX` or `JAVA_HOME` for alternate tool locations. The
script accepts a trusted local mGBA libretro core and never downloads one.
By default it uses the checkout containing the script; `GBA2APK_ROOT` can
point it at a different checkout. It builds an original synthetic cartridge
in a temporary directory and removes it before invoking detached Java.

| Case | mGBA IRQ sees Timer1 | Java joined | Timer flag only | Both flags |
| --- | --- | --- | --- | --- |
| Original mixed block | Stopped | Enabled | Enabled | Stopped |
| Fixture-only guest branch to fresh literal tail | Stopped | Enabled | Stopped | Stopped |
| Either shape, with base mutated and restored | Stopped | Enabled | Enabled | Enabled |
| Original mixed block with unadmitted DMA offset | Stopped | Enabled | Enabled | Enabled |
| Either canonical shape, with IRQ disabled in IE | No IRQ | No IRQ | No IRQ | No IRQ |

The additional proof accepts the tested six-instruction sound/DMA prefix
without moving or splitting its stores, discards its literal provenance, and
requires a new canonical timer literal before the existing timer-access proof.
It does not evaluate or replace the guest's instructions.

The script checks the expected generated dispatch entries, exact emitted
equality for rejected cases, and exactly one prefix DMA write in Java.
Set `BASELINE_GBA2APK_ROOT` to a checkout before this change to also compare
every generated file with the defaults and older opt-in.
With IRQ enabled, both engines report N+C in the saved IRQ status and at
completion. The opt-in recovers the order of the IRQ and Timer1 write, not
exact timing: the reference IRQ observes loop counter -9, Java still -10.

The test does not prove behavior on Snek, a physical GBA or Android, nor does
it exercise an active DMA transfer. No game code, cartridge image, or
generated Java class is part of the experiment.
