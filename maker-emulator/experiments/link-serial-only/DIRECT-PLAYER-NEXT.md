# Wiring the tested SIO seam into Direct Player

This document is an implementation checklist, not an Android compatibility
claim. The driver protocol must remain distinct from the snapshot-based
libretro fork. No ROM, full save, snapshot, or hash needs to be advertised or
sent for a raw Multi-Pak link. The linked games can themselves send game data.

1. **Native engine.** Add `direct_link.[ch]` and single-owner JNI methods
   for attach, receive, bounded outgoing dequeue, status, and detach. Keep
   the driver inside `struct Direct`; attach through `GBASIOSetDriver`,
   extract only the stock core's SIO guest writes, and schedule IRQ/BUSY
   completion through the pinned mGBA timing API. Cancel the event and
   restore normal unlinked SIO before freeing/reloading/resetting a core.
   Do not replace its `mCore`, renderer, audio capture, or SRAM provider.
2. **Owner scheduler.** `DirectActivity` already uses a single
   `DirectCoreOwner` HandlerThread. Ordinary solo calls keep
   `nativeFrame`. Link needs a bounded native subframe execution path
   returnable at a serial barrier before more guest cycles retire. Begin
   with `mCore::step` as correctness oracle; benchmark and then optimize
   `mCore::runLoop` slicing only with exact PC/cycle/IRQ regressions.
   Never park inside JNI waiting for a socket; Java posts validated incoming
   data to the owner and reschedules the suspended subframe. Report WAIT
   without publishing a new bitmap, draining PCM, resetting the frame clock,
   or incrementing the autosave frame counter. On bounded real timeout
   abort the round, cancel completion, then continue unlinked.
3. **Bilateral timing and mode messages.** READY means the remote player
   is authenticated, confirmed, and also in matching multi mode. Sample
   the guest transfer latch at SIO start, not from a later CPU frame.
   Exchange the two words and sequence/generation with peer mode changes
   and timing barriers; do not let latency alter virtual transfer duration.
   The host fixture's cooperative cycle scheduler does not prove this for
   independent devices. Handle asymmetric mode exit, stale in-flight
   responses, duplicate replies, different-speed processors, and fresh
   mode re-entry. Never blindly replay a prior word or silently claim
   success if a transport dies midway.
4. **Connection.** The Player may advertise LAN only after a visible
   opt-in, on the selected local network; announce protocol/service only,
   never ROM name/hash or save metadata. Join by chosen NSD result or manual
   local address. Verify an invitation-bound TLS peer or equivalent standard
   authenticated channel and require explicit host and guest approval
   before SIO attach. “Peer linked” and “game exchanged data” are distinct
   states. Keep TLS/socket workers off the emulation owner and network
   endpoints closed when leaving link UI or entering the background. Use
   the same bounded, typed framing through Bluetooth Classic/USB IP later.
5. **Controls and state.** Disable speed overrides, cheat groups, rewind,
   quick/auto/slot-state saves and state restore for pending/live Link.
   Account for the fact that a previously applied cheat can leave changes
   in live memory or SRAM; require a clean game session where necessary.
   Do not change normal cartridge SRAM writes to the local save file and
   do not auto-reset when leaving or reconnecting. A disconnect warning
   should tell the user when an in-game trade outcome is unknown.
6. **Release gates.** Run the two generated ROMs through exact Android
   Player JNI including the two guest rounds, A and B roles exchanged,
   and simulate a dropped/late packet, app background, permissions, and
   retry. Record actual game exchange plus frame/PCM rate and wall latency
   on LAN; repeat on an explicitly user-owned Multi-Pak game separately.
   Prove no unexpected outbound bytes (driver events and cable words only)
   and no regression in ordinary single-player rendering, controller,
   audio, SRAM and state I/O. Very frequent handshakes may need tighter
   engineering than a per-transfer Wi-Fi round trip; no parity claim yet.

## Native slice/queue increment

`player/native/direct_link.[ch]` is a native component built into the two
Player libraries but **not activated by the Player**. The boundary takes
owner-thread operations only: attach a new generation, confirm peer mode,
poll bounded outgoing typed events, admit validated incoming events,
advance a bounded CPU slice, or cancel. It has no sockets, sleeps, clocks,
JNI registration or Android permission code. A host parks at an SIO offer
until its exact answer; duplicate, wrong-role, wrong-generation,
wrong-round and bad-baud events do not advance it. Queue overflow ends the
session rather than silently losing messages. Cancellation deschedules the
custom event and clears the driver before the caller resumes solo.
Do not use the in-memory event struct as a wire representation.

The host test below executes the two distinct actual guest ROMs through
this reusable component. Both finish two generations (exit/reentry without
reset); combined frame publications are counted separately per Core and no
virtual cycles pass over repeated WAIT calls. It also checks bounded queue
overflow and aborting a scheduled completion without a fresh IRQ. The
disabled path exercises the stock solo renderer, samples and SRAM on both
sides; dormant Link plus two arm/cancel operations match all 12 frame
buffers and the actual stereo PCM sample bytes exactly.

    MGBA_SOURCE=/pinned/maker/mgba MGBA_HOST=/host/static/build \
      GBA_LLVM=/path/to/ndk/llvm/bin \
      bash player/native/tests/check-direct-link.sh

Still required for a usable APK: the owner-thread JNI adapter, timed peer
admission and event scheduling across independently advancing devices,
authenticated transport, pending/live locks for speed/cheats/states,
foreground lifecycle, and release-gate tests over Android. Cooperative
cycle balancing in this proof is not a substitute for solving independent
guest scheduling and real transport latency. Native test success does not
mean Wi-Fi, Bluetooth or USB are connected.

## JNI/owner bridge increment

`DirectLinkNative` now wraps an actual `Direct` session without duplicating
cartridge, live memory or battery saves. Its separate frame path only copies
pixels on FRAME, never while waiting or yielding. `DirectLinkOwner` accepts a
bounded nonblocking authenticated/preconfirmed Channel; MODE envelopes have
no game content, and OFFER/ANSWER envelopes only have lease, round, baud and
the actual serial word. The owner negotiates fresh in-channel epochs after
mode exit. Only the owner HandlerThread can touch the handles. The Activity
entry points take an already admitted channel and do not themselves listen,
pair or authorize. An ordinary single-player launch never creates a link
driver and keeps the old Direct frame path.

The guest may stage its send word later than an offer arrives. Keep one
pending offer while allowing at most two guest frames for its latch to be
prepared, then sample the actual latch to allow legitimate repeated words.
It is not a substitute for arbitrary Internet latency. An outgoing cable
word is flushed before additional guest slices may clear it on mode exit.
For an already admitted clock, a remote mode-exit notice does not cut off
the completion and its IRQ halfway. A lost response is a bounded host-side
failure, not a fabricated result; once any peer has observed a word, Link
cannot guarantee an atomic exchange if another player disconnects.

`bash player/native/tests/check-direct-link-jni.sh` (with pinned PIC mGBA,
ARM LLVM, and JNI headers as indicated in the script) runs Linux JVM/JNI
against two real Direct cores over a private in-memory typed channel. The
test proves reentry, video, distinct local SRAM, native lock of save states
and cheats, and return to standalone playback/state save after a dropped
answer. It is not a two-Android network test. LAN pairing/UI, a real two-APK
validated transport path, performance measurement and hardware acceptance
remain separate release gates.
