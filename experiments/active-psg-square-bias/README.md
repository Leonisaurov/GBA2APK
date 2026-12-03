# Optional single-square2, high-bias mode-0 active mix projection

Run: JAVA_HOME=/path/to/jdk bash check.sh /path/to/GBA2APK /path/to/pinned/mgba_libretro.so

This separate test-only hypothesis copies an unmodified Game.java, then
adds an explicit cold-start fixed-rate option to that temporary copy.
For non-neutral 32 kHz PWM while only square2 is active, it accumulates
Direct Sound and square2 separately by physical output, clamps each
sum around the programmed bias, and averages. Other PSG voices, PWM
resolutions and neutral bias keep the existing route. The actual
comparison executes the original four synthetic configurations with
and without the projection. It asserts byte-identical neutral route
and confirms both biased signed-RMS errors improve in the shared and
split timer windows, aligned and independent routes, using the
original single neutral-calibrated gain and phase offset. No fitting
to the candidate or high-bias PCM is performed.

This is a narrow measured hypothesis. No physical hardware, Android,
exact PCM, other sound sources, complex routing transitions, or PWM
quantization equivalence is claimed. Do not enable by default. The
template is source-only and writes scratch guest/PCM only inside the
test runner's temporary directory.

For a compact independent holdout, run check-solo.sh with the same
arguments. It puts Direct Sound routes at zero while square2 is still
active. A single compiled detached Program is reused for four JVM
runs; Java selects the bias in the host before the guest runs. The
pinned native reference uses two equivalent synthetic setups with
the bias set via MMIO. A gain is locked from the neutral early
window; signed centered amplitudes are compared in two windows
rather than treating phase or PCM equality as established. Both
polarities improved in each biased window and neutral Java PCM was
byte-identical. This is a positive, executed mode-0 case. Other
oscillators and non-mode-0 PWM deliberately retain the old path;
they are excluded by the experiment, not rejected as invalid GBA
inputs or certified by the solo holdout.
