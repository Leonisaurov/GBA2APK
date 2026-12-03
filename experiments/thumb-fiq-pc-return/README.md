# FIQ-mode arithmetic PC return into the Thumb SYS bank

Run `bash check.sh SCRATCH_DIRECTORY TRUSTED_MGBA_0.10.5_LIBRETRO`
with ARM GNU binutils, Python, Node and a Java 8-targeting JDK. Two original
guests set distinct SYS and FIQ bank values and explicitly construct
an SPSR that describes Thumb SYS with N and C set. The ARM FIQ code
returns via either `SUBS PC,LR,#4` or `MOVS PC,LR`, both using an
even LR. The return mode is from SPSR, not the would-be BX state tag.
Thumb verifies N/C and samples visible SYS R8/R9/SP/LR. An explicit
Thumb BX returns to ARM, re-enters FIQ, and verifies the original FIQ
R8/R9/SP/LR and SPSR independently.

Both mGBA and detached Java (zero cartridge bytes) must agree on all
12 words for each guest. This complements the host-seeded LDM^ bank
vectors and ordinary Thumb POP/BX tests; it does not test a live FIQ
device firing, IRQ timing, raw game material, or production changes.
