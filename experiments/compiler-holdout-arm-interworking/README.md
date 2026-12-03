# Literal Thumb BX into an ARM switch corridor
Run: bash experiments/compiler-holdout-arm-interworking/check.sh TRUSTED_MGBA.
The original synthetic files are built from source, with no game ROM
or snapshots kept in source control. The JVM detached mode uses zero
cartridge bytes. Attached Java and the independent mGBA F1 oracle
show what the original guest is permitted to do before scope checks.

A proved Thumb literal veneer enters an ARM LDR PC after its normal
bound. An index within the exact table reads a functionally correct row,
but that does not establish ownership of the alternative entrance.
An index outside the normal bound reads a planted adjacent word under
mGBA/attached Java, and is refused without cartridge. The compiler now
records just this proved literal-BX interior arrival and restores the
original operation before output, including when the veneer was seen
after the original guard was emitted. It still records discovered
destinations rather than claiming the control flow is closed.

An entry before the check and a genuinely unresolved register-driven BX
remain separate controls. The latter is not a permit to read outside the
exact address/row and remains an unresolved edge in the audit. This is
not a whole-ROM mixed-ISA proof, nor does it activate the switch option.
