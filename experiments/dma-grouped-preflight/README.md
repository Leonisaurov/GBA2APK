# Preflight grouped DMA control without a partial low-half write

Run `bash check.sh [SCRATCH_DIRECTORY]` with Node and a JDK. A minimal
original fixture supplies the detached Program, and the JVM probe
exercises the checked-in Game MMIO code directly without an overlay.

Previously a rejected 32-bit DMA CNT edit could write the low count
halfword before the high control halfword was rejected. The word-write
path now checks the paired control first whenever timed DMA is enabled.
The check shares the same policy that the ordinary halfword handler uses,
but does not cancel a pending DMA; cancellation still occurs only when
the original high-half write commits. Accepted writes retain their
existing halfword order and count-latching behavior.

A rejected active disable and high-alias active edit leave IO, cursors,
scheduler clock/deadline and observer state intact. The active transfer
ends exactly like a control left untouched. A pending enable edit still
rejects; pending disable, an inactive write, and a write with unchanged
CNT_H still succeed. The probe also verifies an ordinary, untimed edit.
The high-alias control reflects the emulator's existing normalization,
not a new rule about hardware aliases.

The preflight is active only when the existing opt-in timed DMA is in
use. It does not enable timed DMA for any additional transfer.

This is not a general transaction for MMIO, an instruction checkpoint
or a snapshot safety test. It does not certify reentrant or concurrent
writes, arbitrary STR chains, non-DMA groups or hardware cancellation.
