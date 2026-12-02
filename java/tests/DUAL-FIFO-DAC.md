# Direct Sound split-timer DAC cadence

Run `bash java/check-dual-fifo-dac.sh /path/to/trusted/mgba_libretro.so`.
This is a small original ARM fixture, not a game/ROM distribution. It translates
to Java with no cartridge at runtime. The separate pinned mGBA 0.10.5 binary
runs the original as reference. The gate compares steady-window pitches, not
raw PCM amplitude, stereo output, or physical DAC timing. It also checks 548/549
JVM PCM samples per video frame through the split, and byte-identical fresh-JVM
checkpoint recovery from F8 with undrained output, plus continued clock/rate.

Before/during/after the route change, timer 0 keeps FIFO A at 512 Hz and FIFO B
plays 1024 → 256 → 1024 Hz. The PSG control stays at 440 Hz.
On b98afaf before the fix, independent mGBA gave 512/256 Hz after the split,
while the JVM presented about 410/205 Hz at its advertised 32768-Hz output
because Timer 0 and Timer 1 pushed independent output samples. The new path
uses one fixed 32768-Hz mixer cadence after both routed FIFOs select different
timers; each timer still consumes only its own FIFO, with existing gain and
routing. Games that never split keep the existing single-timer fast path.
Once fixed-rate mixing starts it persists, even if both timers are assigned
the same source again, so the output queue never alternates between rates.

At the first switch, queued bytes are retained when the previous cadence was
32768 Hz; an undrained different-rate backlog is discarded before using the
new cadence (the queue carries no per-block rate metadata). The FIFO contents
and held values themselves are not flushed. The fixture checks both cases
with pre-split timer periods 512 and 1024, including the next exact DAC edge.
No checkpoint fields are added. Other sound-bias output resolutions,
analog filtering, Android playback and hardware are outside this gate.
