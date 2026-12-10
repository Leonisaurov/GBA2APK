# ARM pre-indexed literal writeback: bounded detached lowering

Run `JAVA_HOME=/path/to/jdk bash java/check-arm-derived-writeback.sh`.
The ROM-backed control passes; detached formerly aborted at the first
pre-indexed literal load and now passes the synthetic case.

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
architecturally unpredictable alias cases.

Independent oracle:
`python3 tools/tests/compare_arm_writeback_mgba.py /path/to/trusted/mgba_libretro.so`.
It loads a separate synthetic cartridge into mGBA (no JVM), executes four
frames and reads guest-published words preceding a unique completion
signature in the serialized state. In the installed core, e5b00000 and
e5b00002 retained the loaded/rotated result in the aliased register;
e5b20003 and e5b20001 produced the expected data and distinct base
writeback. This evidence is specific to these cases on the independent
mGBA model. It is not physical ARM7 evidence and does not establish a
general rule for architecturally unpredictable alias cases.

The lowering only admits unconditional, ascending, immediate ARM word
loads with pre-indexed writeback. For Rd==Rn it admits only the two exact
opcodes tested in mGBA. For distinct Rn/Rd the allowed positive immediate
is 1–4 and the prior address proof remains required. The fallback
performs the original read and updates Rn only if it succeeds. The
original ARMwrestler failure at entry 0x080010d0 is bypassed; a later
block 0x08001128 in the same displayed frame now reaches a descending
writeback variant, which this change deliberately leaves unmodified.

The follow-up mGBA probe also verified e53000ce after ADD #206, e5300002
at a rotated lane and e5320001 with a separate base. Only these three
descending opcodes were added. The -206 case additionally requires the
+206 derived address witness; fallbacks and writeback ordering remain
the same. The two alias results remain narrowly emulator-observed, not
general hardware guarantees.

The ARMwrestler second selection now crosses block 0x08001128. It reaches
another unsupported cartridge load within the same displayed frame 9,
in block 0x08001184: a register-offset LDR, not an immediate writeback
variant. This extension deliberately does not implement that family.
