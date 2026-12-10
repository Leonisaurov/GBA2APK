# Multi-Pak serial-only prototype (host)

A different route for normal Maker Link: keep the existing Direct `mCore` on
each device and give its SIO port a `GBASIODriver`. The peer gets cable events
and the words deliberately written by the game to `SIOMLT_SEND`, not a copy
of the cartridge save, ROM, volatile memory, controller history, or CPU.
The game's normal multiplayer still intentionally sends game-defined data
(e.g. a creature and trainer metadata in a trade). Never label it “no data
sharing.”

    MGBA_SOURCE=/pinned/maker/mgba MGBA_HOST=/host/static/build bash check.sh

This lab pair uses two stock mGBA cores and a private UNIX message socketpair.
The emulated MMIO bus starts and completes each transfer; the two data words
cross the test socket in bounded 8-byte envelopes. Checks cover all four baud
clocks, the exact last BUSY cycle, ID, the four result registers (including a
legitimate 0xffff), IRQ enabled/disabled, eight stale reply denials, cancellation
with a queued completion, and independent SRAM bytes. It uses controlled
MMIO stimulus, not two guest CPUs running a multiplayer game. It is not being
compiled into a Player APK and does not listen on LAN.

A production bridge still needs:

- Separate UI/engine scheduling. Only the owning emulation thread changes SIO.
  Transport threads move bounded framed peer messages and never touch guest
  memory. Pause virtual time at bounded transfer synchronization points
  instead of advancing an arbitrary number of guest cycles while waiting.
  Use a wall-clock timeout that disconnects with visible error; never present
  a timeout as a completed transaction.
- Real mode-entry/exit and session state. Ready only after both guests publish
  eligible Multi-Pak mode and their peer is admitted. Use authenticated
  session generation and sequence numbers, reject stale frames, and establish
  a fresh round if the game exits and re-enters cable mode. Detach cancels
  timers, clears BUSY and previously accepted packets, never writes success
  or raises a fresh guest IRQ. If disconnect occurs during a trade, tell both
  players that its outcome cannot be assumed.
- LAN NSD opt-in host visibility with manual IP fallback, an authenticated
  encrypted peer channel and explicit host/guest confirmation **before**
  mounting SIO. No passive background advertising, Internet listener or
  ROM/save upload. No remote ROM input or full-save protocol fields. On
  BLE, RFCOMM and USB-network alternatives, preserve the same rules; USB
  direct still needs supported host/accessory roles and verification.
- A Link lock in the Player for connection attempts as well as active games:
  speed 1x, disable cheats & state save/load/rewind; foreground-only initially.
  Existing cartridge save data stays local to each mGBA core. Never
  auto-restore a previous guest state on peer disconnect.
- Validate with both guests actually running a purpose-built rearmable ROM,
  then a commercial Multi-Pak game on private user-owned copies. Measure
  expected word traffic, latency, playable frame/audio rate, and timeout
  behavior; per-transfer networking can be too slow for some games.
  RFU, multiboot and non-MULTI SIO modes are not implemented here.
