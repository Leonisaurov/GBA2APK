Synthetic ARMv4T user-bank transfer fixture for LDM/STM with the S bit set,
without PC or writeback. It varies all four addressing modes, two base
locations, and FIQ, IRQ, Supervisor, Abort, and Undefined mode.
It verifies register order, adjacent memory fences, unchanged base,
USRSYS SP/LR even in privileged mode, and the FIQ r8–r12 split.
The integer table is independent of both execution engines.

Run `./check.sh /path/to/pinned/mgba_libretro.so` with Python, Node and Java.
Verified with mGBA 0.10.5 commit 26b7884. Fixture bytes are generated locally
without an assembler and removed before the detached cold Java execution.
Exception return, base/writeback overlap and cycle accuracy are separate.
