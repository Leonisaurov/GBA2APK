# Runtime image identity at a reused RAM address
Run: bash experiments/compiler-holdout-ram-epochs/check.sh CLANG TRUSTED_MGBA
with ARM GNU binutils (ARM_NONE_EABI_PREFIX), Python, Node and a JDK.

One original freestanding C function is compiled by the actual Clang
ARM7TDMI frontend as two Thumb images and one ARM image. An ARM startup
performs immediate DMA3 with word width for the first install and
halfword width for the second, then calls each guest through BX and
checks a separate return and canary. The two independently disjoint
destination controls finish F1 in mGBA and detached Java. They expect
the first result 9 and the second result 120 (Thumb) or 63 (ARM).

At a reused physical destination, mGBA independently agrees with those
values but detached Java fails before the first install: PC block
080000c0, original first STM launches DMA at 080000e8, ROM source
08000180. Both transfers are syntactically discovered, but the bank proof
rejects overlapping distinct images, even when the tagged PC is identical.
For the mixed-ISA variant the address-global exported roots give both
tags to both copies, not the specific post-install owner. The harness
asserts the current refusal as an explicit known limit, not passing
semantic parity for overlap. A future repair needs bank-qualified roots
and active identity on installed RAM, not reading general ROM bytes.


Ordinary no-cartridge (without typed CRT) refuses the first transfer in
all four builds. With typed CRT enabled, only the two disjoint controls
complete. Equal PC, ISA tag and plausible register contents do not
identify the installed code; the two Thumb donors have the exact same
tagged RAM address and ABI but distinct results. Selection must depend
on the completed install at that address (and invalidation on writes),
not on whichever image happened to be compiled or first dispatched.
