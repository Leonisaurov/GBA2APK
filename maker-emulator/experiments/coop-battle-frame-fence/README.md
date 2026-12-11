# Laboratory pre-frame co-op battle fence

Run bash run.sh. The runner extracts the exact DirectActivity tick
fragment, checks the pre-native and post-native anchors, and compiles a
temporary host fixture with synthetic native/cable/audio/storage callbacks.
Nothing in Player, JNI, sessions, framing, or Android is changed.

The proposed owner seam runs before input, motion, cable render or
nativeFrame. While parked it drains at most four *typed* checkpoint
messages per tick on an independent owner-side pump, honoring a monotonic
short deadline. It avoids the ordinary scene/keyboard owner pump, whose
heartbeat depends on frames, so a blocked frame does not satisfy or expire
that legacy admission. A fresh authenticated opposite-role witness for
the exact checkpoint is required, and the typed queue must be drained
before checking local native readback. Open transport alone, queued
stale data, a conflicting fifth packet after the poll budget, expiry,
unconfirmed local/peer state and reconnect do not release the fence. No
frames, input, audio, motion, display, autosave or manual restore occurs
while parked. The positive lab permits only a single scoped frame and does
not implement cycling turns or match ending.

The fence controls predicate remains set after the ordinary owner/socket
retires. None of the save/restore/rewind calls in the fixture run after
retire. A real end/recovery path will need to verify an explicit safe
native outcome from the exact guest; disarm and routine closure do not
constitute that evidence. With a future production route, the Owner must
own the fast runtime and main process boundaries. This is not proof of
actual Android callsite wiring or lifecycle and battery bypass coverage.

This lab deliberately lacks an encoder, socket, BLE/USB, ABI, exact
battle profile, build or mod. It does not change ABI4/7 framing. The
deferred pump/readback must be supplied by a future separately
negotiated exact-native path; no proof of product pairing, native guest
park, reconnect, or release.
