# Mixed-mode callee-saved state differential

Run `bash check.sh SCRATCH_DIRECTORY TRUSTED_MGBA_0.10.5_LIBRETRO`
with GNU ARM binutils, Node, Python 3 and a Java 8-targeting JDK.
An original ARM caller changes to Thumb via a literal BX, the Thumb
entry calls a Thumb leaf with BL, and the wrapper returns to its original
ARM-state continuation. The leaf deliberately clobbers R4–R11 and saves
and restores them using its stack, with Thumb high-register moves for
R8–R11. The result includes all eight registers, SP, ARM mode and both
execution-stage markers. Runtime Java input is zero bytes.

One derivative omits R10 restoration; only R10 changes in the final
result, in both mGBA and detached Java. This demonstrates architectural
translation of the save/restore sequence, not a guarantee that BL or
interworking implicitly preserves any callee-saved register.

The compiler has ordinary emitted branch/return effects plus audit
locators for some Thumb links; those do not summarize a callee's
preserved-register values or prove balanced stack/alias-sensitive
restoration across all paths. A retained-owner certificate must derive
preservation and a paired return for the concrete path; subroutine ABI
convention, matching numeric register contents, or this differential
alone are not sufficient. No grant or production change.
