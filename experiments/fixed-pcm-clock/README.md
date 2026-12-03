# Fixed-rate PCM via the existing PSG-enabled path (JVM experiment)

Run JAVA_HOME=/path/to/jdk bash check.sh /path/to/GBA2APK. Requires Node,
Python and a JDK. The runner patches only a temporary copy of Game.java and
builds a synthetic detached Program. No Android APK, commercial game, emulator,
audio output file or default feature enablement.

This optional cold-start opt-in holds one 32,768 Hz output clock and delegates
to the existing PSG-enabled mixer. FIFO routing, timer reload and prescaler
writes still occur at guest clock boundaries; the output holds the currently
latched Direct Sound sample at each 512-cycle host tick. This intentionally
adds silent or repeated samples as appropriate: the timer's guest rate is
not the host rate. Existing older queue data is never discarded because a
tested rate switch occurred, but the ring is bounded. A full ring drops
the newest host sample, preserves old data, and resumes appending after a
drain; the guest timer and FIFO are not backpressured. The current runtime
does not expose a cumulative dropped-sample counter. The probe verifies the
producer/consumer indices and returned bytes, not an invented drop metric.

No hardware waveform/DAC quantization, PSG timing equivalence, or Android
AudioTrack latency/behavior is claimed. Not for live activation or
production enablement. The tests only use modest sample values.
