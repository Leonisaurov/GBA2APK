The detached EEPROM harness prepares all command bits in EWRAM and DMA3
source/destination/count while enable is clear. It checkpoints before
enabling, runs uninterrupted once, and loads the same state in a second
JVM for two replays. Both negotiated geometries (512/8192 B) must preserve
all command bits and registers. A neutral frame leaves the EEPROM blank,
then a single enable writes exactly the selected page, raises DMA3 IF
and clears enable. Acknowledging IF and overwriting the source bits
cannot cause another write or IRQ. The real serial readback and entire
battery match the uninterrupted writer. This is the stage before enable,
not an in-flight DMA bit or an external power-loss test: EEPROM commands
are processed synchronously once the core accepts the DMA enable.
