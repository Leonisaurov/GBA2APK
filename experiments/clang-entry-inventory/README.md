# Linked ARM entry inventory

Run `bash experiments/clang-entry-inventory/check-clang-entry-inventory.sh`
with `ARM_CLANG` (tested 19.1.7), `ARM_GCC` (tested ARM bare-metal
14.2.1), `MGBA_LIBRETRO` (native oracle), and optionally
`ARM_NONE_EABI_PREFIX` (GNU ARM binutils). All binaries are generated
temporarily. No production code or flags are changed.

Four small original providers per compiler independently reach a genuine
Clang PIC shared LDR/TST/EOR/ADD/STR/BX tail. mGBA checks that the function
writes 77 and returns in all eight cases. The static experiment requires
the linked instruction and input relocation for a direct entry, and a
separate provider load chain, exact callback slot and relocation for
a materialized possible target. It never treats an unrelated aligned
word as originating a callback.

In the third provider a boot literal contains only an offset, ARM
constructs the address and stores it to IWRAM, and a different function
loads IWRAM and branches through a register. There is no raw ROM word
equal to the destination, and the result is still a real incoming edge.
A fourth provider contains one raw equal-address decoy, which does not
make the register transfer statically authorized.

The adapter is tightly scoped to these original synthetic layouts. It
does not prove that a callback slot is immutable in general, nor that
these are all possible incoming edges. With current compiler flags,
ordinary audit reports the callback/dynamic branches unresolved even
though the scoped rooted-ARM list is empty. That empty scoped list
must not be used as evidence for global absence of alternative entries.
