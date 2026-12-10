# Direct Sound FIFO reset vs mute and underrun

```sh
JAVA=/path/to/full/jdk/bin/java bash check.sh /path/to/existing/classes
```

Use the existing detached classes directory, not a ROM. This runner
pins SHA-256 of `com/gba2apk/game/Game.class` and `Program.class`
from source freeze `85a23044fade2e83975354e0d5278339d97518ab`.
Only Probe is compiled. The Game gets an empty input and no game
logic is dispatched. No classes, PCM, ROM or backups ship here.

The probe drives the existing register and FIFO helpers with original
sample values. Both A and B are exercised; the other FIFO uses timer 1,
which selects the common mixer clock. Direct calls step exactly one
overflow if requested and one 512-cycle mono output interval:

* Changing the channel gain preserves its held +10 byte, and the next
  output from the shared clock uses the new (half) gain.
* Removing the route silences that channel, keeps the held value and
  doesn't consume remaining shifter bytes in this runtime. Restoring
  the route takes the next byte.
* Setting its reset bit clears held value and remaining shift bytes
  before another overflow, drops the queued continuation and leaves
  the opposite FIFO and timer state intact in this test.
* After consuming all four −2 bytes, the held value remains −2 until
  the next eligible overflow, which outputs zero for that channel.

This verifies the behavior of the pinned JVM implementation, not
mGBA agreement, different ROM profiles, Android, PCM waveform parity
or physical GBA behavior. The probe does not claim whether hardware
also stops consuming a muted FIFO or drives zero on underrun.
