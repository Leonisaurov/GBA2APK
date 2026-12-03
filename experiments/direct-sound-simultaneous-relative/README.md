# Simultaneous Direct Sound A + B + square PSG: relative gain

```sh
JAVA=/path/to/jdk/bin/java bash check.sh REPO EXISTING_CLASSES MGBA_LIBRETRO_SO
```

Requires Node, Python with NumPy and a full JDK. The script checks
fingerprints of the existing detached Game and Program classes from
`85a23044fade2e83975354e0d5278339d97518ab` and the verified mGBA 0.10.5
core. Neither class files nor the core are included.

1. **Java internal mono PCM:** compile only MixedRelativeProbe. No game
   runs. With zero runtime cartridge bytes and held FIFO samples +20/-12,
   compare the output phase-for-phase against live square PSG alone and
   against one FIFO attenuated at a time. In all 384 samples the expected
   residuals are +1280 for the A attenuation difference, −768 for B,
   and +1024 for full mix minus PSG alone; PSG is nonconstant.
2. **mGBA reference spectral gain:** run temporary original synthetic ROMs
   from `tools/tests/dual-fifo-dac-fixture.js` with only the A or B gain
   toggled. Compare 19–89 ms, before the timer switch. Measured ratios
   A/B/PSG: A half `0.50022790 / 1.00000272 / 0.99992355`;
   B half `0.99995175 / 0.49998348 / 1.00004332`.

The two stages have different signals and units. They check relative
gain separation, not absolute gain or PCM equality between engines,
clipping, timing, Android or physical hardware. No PCM files are written;
the scratch synthetic ROMs are deleted. No game ROM is read.
