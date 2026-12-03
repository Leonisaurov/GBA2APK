# Combined Mode3/OBJ and PSG transaction (JVM experiment)

Run `bash experiments/av-state-subset/check.sh` with Node, Git, a
JDK, and GNU Arm binutils (`ARM_NONE_EABI_PREFIX` if needed). One
original 412-byte fixture, one compiler and javac path, one positive
transaction and one altered transaction. The ordinary detached
compiler emits Java and the synthetic ROM is deleted. Game receives
an explicit bridge **only in the staged temporary runtime**.

This composes the separately tested published-frame Mode3/OBJ subset
and square-2 PSG subset. It serializes exact CPU and timer state,
VRAM/PRAM/OAM, permitted LCD/MMIO, published ARGB pixels, PSG channel
and mixer/clock phase, and queued but not submitted PCM in one
bounded, version/build-scoped payload. The InstantSlots decoder checks
all of it against the known fixture in a new Game before the offline
lease can publish a replacement with a single owner compare-and-set.

At F4 the restored last published picture and 448 pending PCM samples
match immediately. Replay to F7 matches all 38,400 pixels, VRAM/PRAM/OAM,
timer/CPU state and the 1,646 newly generated PCM samples against
uninterrupted execution. A different input branch produces a different
picture. With a valid outer envelope and visual portion but invalid
PSG phase, the decoder rejects the whole transfer; existing picture
and audio timeline still both match the continuous instance at F8.

Only the admitted Mode3+one OBJ+one PSG square fixture is covered: no
active-raster state, generalized graphics/audio, Direct Sound, actual
Android output-device queue, Link, reset/load product API, or
production integration. The helper is not a persistence/authenticity
guarantee. No standalone host data or commercial ROM is used.
