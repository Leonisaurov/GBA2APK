# Optional sticky FIFO DMA ownership for same-destination bindings

Run: bash check.sh /path/to/GBA2APK /path/to/pinned/mgba_libretro.so
Set JAVA_HOME and ARM_NONE_EABI_PREFIX where necessary. No real game is used.
inject.py modifies only a temporary copy of Game.java using exact checked
anchors. All runtime activation is explicit and cold; absent opt-in,
nothing is changed in the shared project or default conversion.

For proved repeat-armed, same-destination FIFO transfers, the last channel
to transition disabled→enabled owns that FIFO. A disabled owner remains the
selection and produces no refill; the controller does not fall back to an
older arming. Enabling the same route binds again. FIFO-A queue reset and
master sound off/on do not change the ownership. The current priority
bug and the unchanged default are both in the fixture.

This experimental permission accepts 0xB640/0xF640 and canonical FIFO
addresses. Live destination or changed armed control writes fail before
the register update. Cross-FIFO rearm, mode replacement, unproved timing
configurations, and BIOS register reset are outside the experiment.
No new checkpoint fields are added: ownership is transient and snapshot
capture/resume is not supported by this experiment. It is not a hardware
semantics or bus-time claim. Register writes, IRQ flags, memory word reads
and sample onset are distinct witnesses.

The integrated runner uses two independent synthetic assembly variants and
the prior single-channel deadline fixture. It verifies numeric order and
both singleton migrations, disable-last, same-address rearm, queue/master
resets, two reject cases, early/first/next/second transfer timing, and
byte-identical default vs opt-in diagnostics on compatible controls.
