# ARM pre-indexed literal writeback: intentional RED reproduction

Run `JAVA_HOME=/path/to/jdk bash java/check-arm-derived-writeback.sh`.
The ROM-backed control passes; detached aborts at the first pre-indexed
literal load. Do not add to a green gate until fixed.

In the second ARMwrestler selection, the exception PC 0x080010d0 is a
block entry. The first consumer that actually fails is opcode e5b00000
at 0x080010e4: LDR r0,[r0,#0]!, seeded at 0x080010d8 by a PC-relative
literal. The immediate next relevant consumer is e5b20003 at 0x080010f0:
LDR r0,[r2,#3]!, where a SUB at 0x080010dc produced r2 from the same
literal. Later e5b00002 at 0x08001108 exercises offset +2 with Rd==Rn.
These are all in the same emitted block, not a dominance problem.

The probe independently covers those shapes, ROR by 8/16, an intervening
conditional move that switches to WRAM, and distinct/aliased register
side effects. Preserve the current backend's ordering: for distinct
Rn/Rd update base only after a successful checked/fallback read; for
alias leave the loaded value as the backend already does. This is
parity with the project's convention, not a hardware claim for
architecturally unpredictable alias cases. No recompiler changes.
