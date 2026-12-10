# Explicit offline logic-state subset (JVM only)

Run `bash experiments/explicit-state-subset/check.sh` with Git, Node,
JDK and ARM binutils (`ARM_NONE_EABI_PREFIX` if needed). This assembles
an original 252-byte legal fixture, translates it using the ordinary
empty-profile no-cart Java backend, calculates a fixture/build scope,
removes the input, and runs a JVM probe. Only a temporary copy of
Game.java receives explicit admission helpers.

The fixed binary format contains ARM registers/flags and logic-frame
phase/counters, timer 0 counter and divider phase, allowed MMIO,
and two EWRAM words. The admitted ROM has a straight-line boot and an
ARM loop that reads pressed keys and Timer 0, increments a register,
and writes exactly those RAM words. The same detached program stays
exact on the same branch after F4 restore and F7 replay; taking the
other input branch has a different counter. No reflection, Java
object deserialization, or arbitrary field enumeration.

The generated ROM hash and source build identity bind the codec to
the specific fixture and runtime. Safe defaults are inspected for
unsaved bank registers, reserved RAM, video arrays and persistent
media; the fixture proof and explicit admission reject other CPU
modes, wrong PC/timer phase, extra RAM/MMIO, actual Link attachment
or pending Link lease, prepared executable RAM, active renderer
and visual-run history, clock/IRQ/audio/DMA experiments and altered
battery contents. This is **not** a validator for arbitrary games,
host-mutated runtime objects or a general save-game format.

The real InstantSlots envelope is rooted in a harness-private
directory. Under GamePlayback's offline owner lease, decode and
validate into a fresh unconnected Game, and only then publish that
replacement once by owner compare-and-set. Rejected data (including
well-formed outer envelopes with malformed PC or incompatible inner
build) never mutates the current instance, and successful restore
also leaves the replaced object's alternate history untouched.
The ordinary battery save is not touched. No Android wiring, real
rendered-frame capture, full CPU/audio/video/DMA snapshot, executable
epoch restore, rewind UI, or production support is claimed.
