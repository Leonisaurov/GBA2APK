# MidiKey2Freq SWI 0x1f: lab only
Java now admits the exact-octave subset. Fractional pitches remain unsupported. Run
`MIDI_KNOWN_MISSING=1 node tools/tests/bios-midi-frequency.js [trusted-mGBA-libretro]`
for four fractional-pitch baseline contrasts. Without the variable, the test injects the
candidate method into a **temporary** Game.java before compiling a detached
JVM witness; no Maker, Factory, Java runtime source or production inventory
is changed. All cartridge and WaveData fixtures are authored by this test.
Inputs are limited to canonical aligned WRAM containing the first two words,
MIDI key 0..127 and fine 0..255. Only R0 changes, with the unsigned base
frequency at WaveData+4. The oracle is mGBA HLE, not a physical GBA BIOS.

The portable scale is rounded to single precision. The host mGBA exp2f can
round its scale differently near a midpoint. A witness with base 2340464,
key 118 and fine 248 reaches Java 68910 while glibc mGBA rounds to 68909; all
other observed registers and guards still match. This is not admitted as
production parity, nor proof of sample playback, ROM-backed resource
translation, arbitrary register input or cycle accuracy.

The admitted subset is independently tested without injecting the lab method:
compile `tools/tests/midi-octave-mgba-oracle.c` against pinned mGBA 0.10.5 and
pass the executable to `node tools/tests/detached-bios-midi-octave.js`.
Aligned canonical WRAM and exact powers of two only; no commercial assets,
physical BIOS timing, or claim about sample playback.
