# Mixed MMIO prefix and Thumb Timer0 tail

This synthetic, source-only witness records a limitation of the current
`--irq-timer-mmio-boundaries` opt-in. It is not a game test or a runtime
enhancement. The fixture writes a sound register and the source register of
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

| Case | mGBA IRQ sees Timer1 | Java joined | Java opt-in |
| --- | --- | --- | --- |
| Original mixed block | Stopped | Enabled | Enabled |
| Fixture-only guest branch to fresh literal tail | Stopped | Enabled | Stopped |
| Same branch, with base mutated and restored | Stopped | Enabled | Enabled |
| Same canonical tail, with IRQ disabled in IE | No IRQ | No IRQ | No IRQ |

The script also checks the expected generated dispatch entries, exact emitted
equality for rejected cases, and exactly one prefix DMA source write in Java.
With IRQ enabled, both engines report N+C in the saved IRQ status and at
completion. The isolated opt-in recovers the order of the IRQ and Timer1 write,
but it does not make hardware timing exact: the reference IRQ observes loop
counter -9 while Java still observes -10. A future opt-in that accepts the
original mixed block should update that case's expectations deliberately and
retain the stale-base and masked-IRQ controls.

The test does not prove behavior on Snek, a physical GBA or Android, nor does
it exercise an active DMA transfer. No game code, cartridge image, or
generated Java class is part of the experiment.
