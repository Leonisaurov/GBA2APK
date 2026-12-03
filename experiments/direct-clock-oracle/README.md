# Direct Sound-only clock and mono-fold comparison
Run with a JDK and the trusted mGBA Libretro core recognized by the runner:

    bash experiments/direct-clock-oracle/check.sh . /path/to/mgba_libretro.so

The script modifies only a temporary copy of Game.java to exercise a
per-side DAC clip followed by mono averaging at 32,768 Hz. It makes
original synthetic sound data and no persistent ROM or waveform output.
The frequency peaks agree across the same/split timer stages in the
reference and JVM. Relative transition spacing is close but the
absolute output edge is not phase-aligned. One neutral calibration
matches the other resolution-0 RMS windows within four percent; a
guessed six-bit quantizer differs much more on resolution 3. This is
an experiment about response and sample phase, not PCM equivalence,
hardware proof, or a production setting.

The measured transition is a crossover in tone energy over a
256-sample analysis window, not the hardware MMIO write or DAC edge.
The current experiment bounds relative spacing within 10 samples,
while the absolute phase remains displaced by roughly 9 ms.
