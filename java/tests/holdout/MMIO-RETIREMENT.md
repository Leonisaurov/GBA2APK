# MMIO / Timer observation in detached generated Java

An original ARM fixture; no commercial inputs or generated artifacts.
Run `bash java/check-mmio-retirement.sh TRUSTED_MGBA_LIBRETRO` using Node, Python, Java and
GNU ARM binutils (override `ARM_NONE_EABI_PREFIX` and `JAVA_HOME`).
mGBA 0.10.5 tested. The ROM is removed before each Java run. No real game
is rebuilt and no production source is changed.

1. Start Timer0 with reload zero, do eight ADDs, sample TM0, and write to
   Timer1. Normal JVM observes sample zero and stamps both MMIO writes
   at cycle 22. mGBA observes timer=55 after the ADDs and before the
   second write. The opt-in CPU checkpoint backend takes only the bounded
   straight-line region (seeds its declared registers, no IRQ/boot) and
   sees timer=9 and timestamps 0/10. This corroborates effect order, not
   cycle fidelity.
2. Start Timer0 with an IRQ and do ten ADDs, write to Timer1 and report
   final count. The real guest IRQ handler sees how many ADDs have
   completed; it stops Timer0 and acknowledges IF. mGBA sees 4/10; normal
   block JVM timestamps both writes at 26 and sees IRQ after all ten.
   Existing opt-in fetch-timing plus IRQ scalar cuts stamps the writes
   at 128/231 and services the IRQ after 3/10. This is not cycle parity;
   the CPU checkpoint backend rejects an enabled IRQ (IME).

The fixture is a witness of model behavior and will intentionally flag
changes to the old/default behavior. It does not cover an entire game.
The report checks effect order/canaries rather than exact mGBA times.
