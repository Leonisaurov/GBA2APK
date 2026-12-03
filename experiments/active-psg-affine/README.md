# Active PSG envelope + Direct Sound affine-match discriminator

Run: JAVA_HOME=/path/to/jdk bash check.sh /path/to/GBA2APK /path/to/pinned/mgba_libretro.so

The runner works with synthetic audio-only ROMs derived from the project's
dual FIFO fixture. SQ2 has a decreasing envelope instead of constant gain.
Audio routing is aligned or independent; the source clocks share a timer,
split timers, and return to the original route while the envelope decays.
Both engines use 32,768 Hz host output. The Java probe verifies 548 or
549 samples for every output frame, uses empty runtime cartridge bytes,
and activates only the temporary fixed-clock test opt-in, without per-side
clipping. Neither shared checkout files nor any Git ref are modified.

A first neutral window sets one signed phase lag, gain and offset. None
of those parameters are refit for split/return windows or bias changes.
Report normalized PCM error, the fitted amplitude ratio, and the ratio
of the decaying SQ2 (440 Hz) to the steady A FIFO tone (512 Hz), separately.
A shape measurement in the return window may have little 512 Hz energy;
do not infer a recovered envelope from that unstable ratio. A local phase
search is purely diagnostic and not part of calibration. Java's current
compatibility mono folding is intentional; not using SOUNDBIAS before that
fold is a distinct limitation. Host output samples never hit the 16-bit
clamp in this test. Neutral/reference and biased/reference are distinct,
while neutral/Java and biased/Java are byte-identical. The triangle-
inequality diagnostic bounds any common deterministic prediction's
worst RMS error, not only that of the particular fitted affine map.

Only local pinned mGBA is a waveform reference. No Android, physical GBA,
exact phase/PCM parity or FIFO behavioral change is claimed. Generated
ROM and PCM are scratch and deleted within the runner.
