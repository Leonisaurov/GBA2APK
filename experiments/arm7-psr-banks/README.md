Synthetic ARMv4T MRS/MSR test: switch through System, FIQ, IRQ, Supervisor,
Abort, and Undefined mode for all sixteen NZCV values. Verify six SP/LR
banks, distinct FIQ r8/r12, shared non-FIQ r8/r12, CPSR control/flags, and
independent SPSR values. The integer table is independent of both engines.
It uses only defined privileged operations; User-mode permissions, exception
entry/return and physical hardware timing are outside this test.

Run `./check.sh /path/to/pinned/mgba_libretro.so` with Python, Node and Java.
Tested with stock mGBA 0.10.5 commit 26b7884. The generator emits raw fixture
words, so no cross assembler or cartridge is needed. Cold Java runs after
the synthetic ROM is removed and requires detached execution.
