# DMA-installed Thumb to ARM bridge

Run `bash experiments/dma-interwork-phase/check.sh` with Node and a JDK.
The original ARM caller installs a 16-byte executable bank with DMA3,
enters it in Thumb, takes a live literal via LDR/BX into ARM within the
same bank, and returns to the real ARM caller. Node verifies the recognized
per-instruction modes and refuses an initially mirrored target. The JVM
uses emitted dispatches and removes the fixture ROM before compilation.

The checks distinguish ownership of each phase. Before installation, both
instruction-mode entries refuse. If a write through the physical IWRAM
mirror changes the target literal, Thumb executes the live LDR but the
subsequent BX guard refuses the alias without changing state. A same-value
mirror write to ARM code lets Thumb switch mode, then the ARM entry refuses;
a same-value mirror write to Thumb code instead refuses at Thumb entry and
does not invalidate the untouched ARM bytes. This is not proof of timed
DMA, hardware parity, representative gameplay or Android compatibility.
