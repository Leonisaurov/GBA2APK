# Co-op checkpoint owner seam (host laboratory)

Run bash run.sh in this directory. The runner compiles the real Maker
DirectCoopOwner and existing co-op/keyboard tests against a synthetic Core
and Link. Its only instrumentation is a temporary local observation of
the grant after native HELLO acknowledgement. No product file is edited,
and no ROM, patch, save, key, guest offsets or Android build is involved.

## Where to connect, when exact native capability exists

1. Before opening a socket for battle, authenticate an independently signed
   exact guest capability; both peers must agree to a distinct version and
   fresh transport epoch. Do not use ABI4/7 or the chat keyboard epoch,
   and do not extend CoopChatFraming without bilateral version agreement.
2. On DirectCoreOwner, after DirectCoopOwner checks a fresh same-map scene
   and the native guest acknowledges its current HELLO epoch/commit, that
   owner is eligible to request *a separate* battle invitation. Ordinary
   play/presence approval is not battle approval, and remote coordinates
   are not native checkpoint evidence.
3. For the active battle, the native adapter must read an immutable typed
   checkpoint from its own signed guest: session/grant, operation identity,
   current round, phase and canonical per-role digest. The transport only
   carries a typed authenticated peer observation and never holds a Core.
   The host experiment models a matching common digest and has no battle
   inputs, gameplay invocation, data restoration, or storage API.
4. DirectActivity.tick invokes nativeFrame before DirectCoopOwner.pulse.
   To guarantee no unilateral native advance at a safe cut, a future
   implementation must park at a pre-frame owner barrier and still pump
   the typed protocol within a bounded wait. It must not use the current
   ordinary frame heartbeat or position timeout as permission to proceed.
   The experiment never calls nativeFrame and never claims such parking.
5. Consume the two-sided evidence once and recheck the local checkpoint
   atomically with whatever next-step admission is added later. Existing
   linkControlsLocked is not enough: ordinary Co-op retire closes old
   owner, potentially enabling slots/rewind/autosave/export. The battle
   fence must survive transport retirement until an explicit safe resolution
   from the current exact native boundary. Never reconstitute a departed
   scope from in-band peer data/callbacks. No battery reads/writes or
   remote snapshot restoration belong in the bridge.

Negative controls: invitation without recipient approval, own-only witness,
cross-grant/session/profile/round/role, wrong digest, lost link, off-thread
claim, replay, and unsupported new lead on current chat/legacy transport.
The harness does not prove exact guest admission, real socket negotiation,
battle or Android behavior.
