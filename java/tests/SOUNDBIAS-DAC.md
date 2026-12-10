# SOUNDBIAS: hardware PWM vs frontend PCM

The [Nintendo AGB Programming Manual, §10.8](https://mutantstargoat.com/~nuclear/tmp/gba_prog_manual.pdf#page=105)
specifies resolution modes 00/01/10/11 as 9/8/7/6 bit at
32.768/65.536/131.072/262.144 kHz PWM sampling respectively. That is
512/256/128/64 CPU cycles per hardware sample. It does not mean Android or
libretro must expose a new PCM stream rate for each write.

[mGBA's internal SOUNDBIAS handler](https://github.com/mgba-emu/mgba/blob/0.10.5/src/gba/audio.c#L244-L259)
switches its emulated sample interval and notifies a core stream callback.
[Its libretro frontend](https://github.com/mgba-emu/mgba/blob/0.10.5/src/platform/libretro/libretro.c#L387-L405)
instead reports a fixed 32768 Hz and resamples its internal audio. The
[internal bias/clamp](https://github.com/mgba-emu/mgba/blob/0.10.5/src/gba/audio.c#L353-L360)
adds bias, clamps the ten-bit mixer, removes bias, and scales frontend amplitude;
the returned PCM is not a measurement of physical PWM bit rounding.

`bash java/check-soundbias-dac-diagnostic.sh /path/to/pinned/mgba_libretro.so`
compares twelve original ARM fixtures, four modes times three signed FIFO
amplitudes. Runs independently on mGBA and on detached Java (no cartridge at
execution). A silent PSG channel keeps the existing JVM common mixer active.
Each guest exposes the high byte of ARM PC at the first VRAM pixel; both
engines must show 0x08 (cartridge, not 0x02 multiboot). The probe checks exact
register readback and stable 512-Hz input tone for both
engines, reports hashes and spread, and does not claim cross-engine PCM identity.

Observed on 1976915: all JVM modes at each amplitude were byte-identical
(9,858 samples/18 frames). mGBA returned 9,361 frontend samples at 32768 Hz
for every mode, but three distinct hashes per amplitude; modes 2 and 3 were
indistinguishable in the stamped fixture. Example ±1 steady peak-to-peak:
mGBA 399/393/397/397, JVM 256/256/256/256. The rates and hashes are frontend
observations, not measured PWM carrier output or proof of physical quantizer
direction. Next useful oracle: instrument mGBA's internal `postAudioFrame`
and `audioRateChanged` for cycle deltas, then independently measure a physical
level staircase around quantization and saturation boundaries. No runtime
behavior changes here.
