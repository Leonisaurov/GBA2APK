Synthetic ARMv4T return from a seeded saved program-status register, without
requiring an interrupt, a BIOS or a cartridge. A matrix of 64 returns
checks ARM MOVS PC and LDMIA with PC, status restoration and writeback,
four directed bank/mode transfers (including FIQ in both directions), eight
NZCV combinations and all I/F mask settings. Checks distinct SP/LR banks,
the FIQ split r8, and a known load into r2 even when it holds a different
value immediately before transfer. It does not claim timing, exception
entry, Thumb landing, or automatic static discovery for arbitrary targets.
The target appears in a separate run-time-dead conditional branch to
isolate execution semantics from target discovery.

Run `./check.sh /path/to/pinned/mgba_libretro.so` with Python, Node and Java.
With stock mGBA 0.10.5 (26b7884), native results and detached cold Java after
removing the synthetic ROM match the independent architectural expectation.
