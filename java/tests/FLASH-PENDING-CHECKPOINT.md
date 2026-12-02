# Checkpoint of a pending Flash program operation (JVM)

`bash java/check-detached-save-media.sh` includes this Flash64 witness.
The Game cartridge MMIO protocol receives a real unlock sequence and its
program command but has not yet received the byte/address of the data write.
The guest Flash neighbor already contains a distinct programmed byte.

One JVM captures that stage through Headless and InstantSlots, then records
its uninterrupted final battery bytes. A fresh JVM restores the slot, runs a
neutral frame with no write, submits the data, and compares the entire save
with the uninterrupted witness. The next data write, with different bits,
must not AND those bits into Flash: that would reveal a second consumption.
A second restore after an unrelated neighbor write proves replay from the
same point yields the same result. A separate Game loaded only from exported
raw battery does not get the command latch, and its unarmed write does
nothing.

The real implementation has a multi-write command protocol but no
cycle-timed Flash program busy period in this code path. The boundary
under test is between MMIO writes, never inside Java's synchronous mutation
nor a physical flash chip's programming pulse. EEPROM DMA writes here are
also synchronous, so this fixture is not a claim about mid-transfer saves
for that media. It tests the Headless checkpoint payload and opaque slot
store, not the Android application or a product rewind history.
