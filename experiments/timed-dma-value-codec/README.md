# Scheduler-only DMA value codec experiment

Run `bash experiments/timed-dma-value-codec/check.sh` with a local JDK.
The private byte representation is bounded and versioned only for this
experiment. It is not part of Headless or a game snapshot format.

The codec stages scalar state and four latched channel slots, validates
before constructing another TimedDma, and reconstructs the scheduler
without serializing or even supplying a Bus. The caller later steps the
scheduler with a different Bus. Reflection deliberately ties the probe
to this Java implementation without altering it. Admission is limited to
canonical RAM-to-RAM endpoints, not MMIO, VRAM, aliases or cartridge.

One original two-channel fixture round-trips and replays the same
ordered events at the READ, WRITE and FINISH deadlines. Changing the
source after checkpoint distinguishes a not-yet-issued read from a
latched value about to be written. The new mock bus records exactly two
completion callbacks and the same modeled IF bits as continuous execution.
Malformed payloads reject before reconstruction.

No live Game/controller is serialized. Exact restoration of actual
Game IF, PPU clocks and latches, controller count/control and guest state
is a separate owner transaction; test-host mock IF is not hardware proof.
Do not remove existing experimental checkpoint refusal on this basis.
