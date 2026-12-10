# Checkpoint and Link epochs (JVM only)

Run `bash java/check-link-game.sh --checkpoint`. It generates a small ARM
fixture and removes the ROM before execution. Both endpoints run actual Game
dispatch with a deterministic in-memory mailbox. The checkpoint payload goes
through the real InstantSlots envelope; the storage does not see a Game or know
whether its payload was captured during Link.

The opt-in test distinguishes three cases:

* **Capture during a pending round, restore into a new Game:** RAM restores,
  but READY/BUSY, the pending reply and transport are missing. No abort IRQ is
  synthesized. This is not a faithful restore.
* **Restore during a pending round into the same Game:** RAM rewinds, but the
  old Game still has an attached, busy session and reply already queued on
  its mailbox. This is not a faithful rewind.
* **Abort/detach first, then capture:** a restore brings back the current
  RAM, raw MMIO SEND/control/data and the already-produced interrupt flag.
  Clearing the flag and advancing does not deliver any stale Link event.
  A distinction matters here: an already delivered abort IRQ is real guest
  state; a queued future transfer/interrupt belongs to the discarded session.

The behavior follows the current test-only Headless checkpoint: its reflective
serialization excludes Game's transient MultiplayerSerial and
MultiplayerSession, without rejecting attachment. It includes the guest's raw
I/O array, not synthetic Link register status. InstantSlots stores opaque
payloads, and neither this command nor current application UI implements
product rewind or an Android slots integration.

For a future product integration, gate **both** capture and restore at a
Game-thread safe boundary while fully detached. Treat opening/closing as
unavailable and require the session field/ownership to be gone, not merely
`multiplayerSessionLive()==false`. If an operation follows manual disconnect,
finish detaching and invalidating the old attempt before queuing it. Clear
rewind history when entering/leaving a Link epoch so offline rewind cannot
cross shared game events, and require a new explicit connection afterward.
No change to battery saves, Android UI, or Link protocol is made here.

The portable `GamePlayback` gate can reserve an offline state operation
without invoking storage or Game work under its monitor. The Game owner
supplies the actual detach state immediately before admission. Opening,
attached and closing all hold the same Link lease; even after the lease
is released, a non-detached Game still blocks admission. The operation
excludes frames and new Link attempts until released in a caller's
`finally`. An offline slot may be explicitly loaded later; rolling rewind
instead checks a token from the same gate instance. Any successful Link
claim advances that token, even a canceled opening. Consumers must
discard rejected history rather than retry with the current token.

`bash java/check-app-pause.sh` covers these transitions and races real
worker tasks against Link claim, separately from presentation and storage.
No Android caller is wired to these state-operation methods.
