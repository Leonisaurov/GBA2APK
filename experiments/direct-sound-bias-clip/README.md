# Direct Sound DAC rail witness

Run `check.sh /path/to/mgba_libretro.so` with Node.js, Python 3,
a Java 8-targeting JDK and a trusted mGBA 0.10.5 libretro core.
The small original GBA programs send fixed signed samples through FIFO DMA.

Reference samples come from mGBA's version-checked serialized render pairs
before frontend filtering. Libretro's DC filter makes captured steady output
unsuitable for measuring these samples. Compare DAC units rather than raw
host PCM: mGBA uses 48 host units per DAC unit with its default master volume,
while the Java path uses 32. That output scaling is not changed here.

Each aligned mono bus clips to 10-bit DAC rails after applying SOUNDBIAS,
before Java host PCM scaling. Both A+B inputs must use the same route, or one
must be off. Separate/overlapping stereo routes bypass this narrow correction;
the Java mono adapter does not yet reproduce independent physical DACs.
The test does not claim mixed PSG clipping, PWM quantization or Android
hardware parity.

Reference implementation: mGBA 0.10.5
[audio.c](https://github.com/mgba-emu/mgba/blob/0.10.5/src/gba/audio.c),
[libretro.c](https://github.com/mgba-emu/mgba/blob/0.10.5/src/platform/libretro/libretro.c),
and [serialize.h](https://github.com/mgba-emu/mgba/blob/0.10.5/include/mgba/internal/gba/serialize.h).
