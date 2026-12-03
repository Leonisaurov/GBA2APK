# Thumb halfword IR witness

Run `bash check.sh SCRATCH_DIRECTORY` here (Node and GNU ARM binutils).
Reuses the disposable accepted-block Thumb capture. The one original
fixture exercises immediate and register LDRH/STRH and register LDRSH.
The record separates nominal operand width (two bytes), the base/data
registers, scaled immediate byte displacement or offset register, and
no architectural writeback. LDRSH with destination equal to the base
still records a register overwrite after reading the old base.

The separate parity policies reflect the current JVM helpers: an odd
LDRH reads the aligned halfword and rotates its zero-extended 32-bit
value; an odd STRH writes the aligned halfword; an odd LDRSH reads one
addressed signed byte instead. The classifier does not try to evaluate a
specific effective address or claim two physical bytes for that odd
LDRSH. PC-literal and SP-relative sites remain unknown. The assertions
check generated helper calls without comments and compare generated Java
byte for byte against ordinary emission. They do not execute the guest
or independently validate CPU behavior on hardware.
