# Active PSG and Direct Sound phase discriminator

Run the Java probe with a local JDK and the separate comparison with a
trusted mGBA Libretro 0.10.5 core (the runner checks the exact core hash):

    bash experiments/active-psg-phase/check.sh .
    python3 experiments/active-psg-phase/reference.py . /path/to/mgba_libretro.so

The Java probe changes a temporary copy of Game.java, not the production
runtime. It checks the sample boundary at guest cycles 511, 512 and 513,
and contrasts the active mixer across output bias, PWM resolution and
routing. The single-rate option is experimental. The reference test
makes only original temporary cartridges and reports statistics, not
waveforms or a claim of PCM or timing equivalence. Output is kept as
stereo for the reference so that different per-side clipping is visible
before the project's intentional mono conversion.
