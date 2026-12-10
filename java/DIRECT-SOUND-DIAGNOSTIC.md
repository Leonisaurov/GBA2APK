# Direct Sound A/B: gain and routing diagnostic

Run `java/check-direct-sound-gain.sh [--strict|--strict-gain] [/path/to/trusted/mgba_libretro.so]`
from the repository root. Requires Node, JDK (or `JAVA_HOME`), and Python 3 with
NumPy. The optional core must already be installed or verified locally; there
are no downloads. The script creates and removes all ROMs, compiled code and
PCM in a private temporary directory. Nothing builds or runs an APK.

Fifteen synthetic variants run ARM code that builds a signed 512 Hz waveform in
IWRAM; timer 0 and DMA1 or DMA2 feed FIFO A or FIFO B. The same fixtures either run as detached
translated JVM code with an empty profile and no cartridge bytes at runtime,
or run as original fixtures in optional mGBA. The gate compares steady-window
FFT peaks (45–250 ms) within each engine; it does not compare PCM bytes across
engines.

- Full/half mix gain (solo and with 440 Hz PSG): reference halves A without
  affecting PSG. The JVM must match this ratio. A
  50%/100% comparison at fixed left-only, right-only and dual routing
  isolates gain independently of stereo. B compares bit 3 independently
  (FIFO A uses bit 2) for DMA2 both solo and with PSG.
- Left/right-only routes: mGBA has no signal in the opposite channel. Current
  JVM provides only mono PCM and left/right fixtures produce the same signal;
  stereo is reported as unavailable, not as a pass.
- Half-amplitude input halves output. Halving DMA sample rate with period
  adjusted to preserve pitch leaves approximately the same amplitude;
  disabling both A routes removes A without affecting PSG. These are
  controls, not known failures.
- Full reference gain measures about 1.496× JVM on mGBA 0.10.5. That's an
  output scale comparison, not a pass criterion or a proposed correction.
  [mGBA mixing](https://github.com/mgba-emu/mgba/blob/0.10.5/src/gba/audio.c#L353-L386)
  applies independent gain bits and additional frontend normalization.

Default exit status fails on fixture/control or optional reference validation
failure; JVM gain and mono limitations are separate explicit result fields.
`--strict` also returns nonzero for missing JVM gain or stereo conformance;
it is intentionally red until the probe and output expose both channels.
`--strict-gain` requires gain conformance but does not require stereo.
The two JVM mixing paths are FIFO timer overflow (solo) and PSG-clocked
mixing (held PCM). Gain belongs before mixing on each branch; halving the
final mix would move the PSG control, and merely scaling the output would
not change ratios. The sign of PCM must be preserved.

This covers steady FIFO gain and A muting/routing, not simultaneous A+B,
timer edges, mix clipping, exact PCM, Android output or physical hardware.
