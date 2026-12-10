# Bounded consecutive BGR555 palette ownership

Run bash experiments/multislot-bgr555/check.sh with an installed JDK.
The originals are synthetic Thumb constructors and an already verified
copy-to-RAM/ARM copy path. The scope is 2–4 consecutive 32-byte slots,
ending in the same physical BG or OBJ bank, an immutable halfword
source outside the owner code/literals and known copied code banks,
and the same exact ARM conditional transfer veneer. The guard relates
live source and destination offsets, count, caller and condition at
each load. Every ARM store, update, flag and branch remains original.

Before the patch, a 64-byte variant degrades to an unscoped read at
0x08002240 (lectura de cartucho no traducida) with its ROM deleted.
The new tests compare all 512 physical PRAM halfwords and the
resulting registers/flags to the original ARM copy run with cartridge
data available. Byte-pattern proofs reject malformed lengths, aliases,
partly outside resources, crossings between banks, and inconsistent
live receiver/caller states. The detached game cannot read the palette
outside the admitted transfer. This scope does not cover dynamic
allocation, palette DMA of unknown source or crossings between BG/OBJ.
