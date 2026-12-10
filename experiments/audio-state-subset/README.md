# Single-PSG-channel state and unpublished PCM (JVM experiment)

Run `bash experiments/audio-state-subset/check.sh` with Node, Git,
Java and GNU Arm Embedded binutils (`ARM_NONE_EABI_PREFIX` if
non-default). The ordinary compiler translates an original 260-byte
ARM fixture to detached Java, then the fixture ROM is deleted. Only
a temporary copy of Game receives the explicit audio codec.

This state schema admits exactly square channel 2, falling envelope,
no length stop, 32,768-Hz PSG mixer, no rendered or unsupported device
state, no active RAM code, no Direct Sound, no Link, and an owner-thread
logic-frame boundary. It serializes square length/volume/envelope,
oscillator duty phase and divider, DAC sample-clock remainder and PSG
frame-sequencer counters **separately** from undrained PCM. The ring
is linearized tail-first while locked and bounded by its true capacity.
Samples already returned to the host are deliberately absent. The
harness has no Android audio device; a real player must quiesce or
replace its output device/buffer generation to avoid replaying stale
already-submitted samples.

At F4 the restored replacement drains exactly the same non-silent 448
pending samples as the continuous instance. With both now drained,
F5–F7 produce 1,646 further identical PCM samples. A synthetic
queue-free but otherwise legal snapshot loses output immediately.
A bounded shifted oscillator and a bounded shifted sample clock each
retain the old queued PCM exactly but diverge from the next generated
output. Those legal but different histories also show why checksum
validation is not authentication. An actually out-of-range oscillator
phase and Direct Sound/Link capabilities fail without switching owner.
The real InstantSlots storage and GamePlayback replacement lease are
used; nothing is added to Android, Factory, or production runtime.
No broad PSG, other audio modes, timing parity against hardware,
full audiovisual snapshot or host PCM persistence is claimed.
