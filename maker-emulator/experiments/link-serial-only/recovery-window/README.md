# Generic Link: conservative fresh-epoch recovery policy

Pure Java owner policy extending the evidence from the native
[cut harness](../DIRECT-CUT-LAB.md). If an old transfer was interrupted,
including uncertain final READY, there is no automatic recovery of that
epoch. Do not replay a serial record, chat, gift or game state. This model
does not add message formats or any Player path.

A future caller may retain a short opportunity only for a pre-existing
bilateral, idle fence on the old socket, no pending or queued work and no
stepping since that fence. The positive case authorizes exactly one
**new empty** epoch, with the same authenticated peer/session, fresh
approval, matching fence and both owners idle; it does not resume native
state or imply the game's own ability to re-enter Link. Cross-peer,
cross-session, duplicate, changed fence, uncertain commit, explicit
disconnect or expiration refuse. A reader/writer stall within the old
lease is a different case and not affected here.

Run `bash check.sh`. The fixture supplies the identity and owner-boundary
assertions, so this is **not** TLS, Android or native serial evidence.
Independent next holdout: tie the decision to two exact paused native
owners with a fresh pinned TLS capability, old socket severed, and
assert the first genuinely new serial transaction uses only fresh-epoch
bytes. Prove the final-READY cut cannot pass that same entry point.
