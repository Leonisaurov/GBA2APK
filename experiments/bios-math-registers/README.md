# Detached Division BIOS register contract

Run `ARM_PREFIX=… MGBA_SRC=… MGBA_BUILD=… ./check.sh` with independently
built stock mGBA 0.10.5 and GNU ARM binutils. The paired cases run both
SWIs 06 (Div) and 07 (DivArm), ARM and Thumb, and two boot/sink placements.
The independent reference calls the pinned stock HLE service for the
same input registers; generated Java runs from a cold boot with the
authored cartridge and ELF removed, using `--audit --no-cartridge`.
Compare R0 quotient, R1 remainder and R3 absolute quotient; do not infer
preservation of scratch R2 from the stock computation.

The 28 admitted cases include signed division, INT32_MIN / -1, and
input -1/0/1 with divisor zero. For larger magnitudes when dividing by
zero, no numerical result is claimed: the real BIOS may hang and the
HLE result is not authority for pretending it completed. The four
authored negative guests stop before changing registers or writing
the receipt. No retail ROM, BIOS image, cycle/hardware claims or APK.
