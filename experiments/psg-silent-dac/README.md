# Per-channel Direct Sound clamp in optional PSG-silent fixed PCM (JVM)

Run: JAVA_HOME=/path/to/jdk bash check.sh /path/to/GBA2APK

The script injects a synthetic-only opt-in into a temporary copy of Game.java
and generates a detached Program using the repository's original dual FIFO
fixture. The common checkout, Git refs, Android factory and default audio
path are not modified. It consumes no commercial game and writes no audio
output file.

On the 32,768 Hz clock, only when square 0, square 1, wave and noise
voices are off, scale each Direct Sound sample, add it to enabled physical
left/right outputs, saturate each signed output around SOUNDBIAS, and take
the arithmetic mean for the existing mono frontend. It is not a stereo
frontend or hardware PWM emulator. When any PSG voice is active the
experiment retains the existing mixed path without attempting to change its
bias behavior. Tests include high/low/neutral bias, same/split guest timers,
both polarities, independent opposite routes, no default change and an
actually active PSG square preserved against the previous fixed mix.

Pinned mGBA 0.10.5 observations on a separate original synthetic fixture
verified stereo separation and differing response to SOUNDBIAS in both
timer phases; they establish good diagnostic direction, not PCM equality
with this approximation. The transient switch is a harness configuration:
no snapshot portability or Android/hardware parity is asserted.
