# CPSR write masks across ARMv4T privilege modes

An original synthetic ARM cartridge checks CPSR writes in privileged System
mode and unprivileged User mode. For each mode it executes ten field/operand
patterns with four NZCV inputs and EQ, NE or AL, crossing register and rotated
immediate encodings. Each of the 240 vectors reads CPSR and uses four
subsequent conditional instructions to independently observe the live
flags. User code may change the selected flags but not I/F or mode;
System writes change exactly the selected implemented bits. The extension
and status bytes have zero in the operands; no behavior for setting
reserved bits, changing the live Thumb bit by MSR, or accessing an
unavailable SPSR is asserted.

See Arm Architecture Reference Manual DDI 0100D, section A4.1.32
([manual](https://stuff.mit.edu/afs/sipb/contrib/doc/specs/ic/cpu/arm/DUI0100D_ARMARM.pdf#page=160)).

Run `bash check.sh /path/to/pinned/mgba_libretro.so [--mutation-control]`
with Python, Node and Java. The architecture-derived table must agree
with stock mGBA 0.10.5 (26b7884) and cold detached Java after deleting the
ROM. Static audit checks the complete direct route and count of MRS
sites. The optional negative control removes the write permission
guard only in a disposable Java build and must change User vectors
without affecting System vectors. No production change, mode interworking
or timing claim.
