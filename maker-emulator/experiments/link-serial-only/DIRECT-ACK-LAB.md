# Generic cable: opt-in application receipt experiment

This is a host experiment, not the transport used by Maker. Two actual mGBA
SIO controllers run the generic serial bridge; a deterministic in-memory
mailbox models drops, exact replay and duplicates. No games, Web/TLS server,
Android dependency, or change to the shipped v1 event format.

| Owner | Boundary |
| --- | --- |
| Host | Stop after taking OFFER. APPLY only the first matching ANSWER; native now schedules completion, but do not step. Send RECEIPT for that exact ANSWER. Release on matching READY. |
| Receiver | Accept OFFER once. If deferred, allow owner work so the older game can reach SEND staging. Stop after taking the captured ANSWER, before next work. Replay the immutable response on duplicate identical OFFER. On matching RECEIPT send READY; release no earlier than a successful local READY write. |

The host can retry OFFER while ANSWER is missing and send the identical RECEIPT
again after an identical ANSWER; a duplicate RECEIPT returns the same READY.
No duplicate enters the native bridge. In an integration, owner means the
thread that alone can touch the core; a socket thread only queues events.
Pause applies before stepping CPU/keys and downstream frame/audio/save
publication. Don't block the socket loop when paused. Carry the complete
response identity: authenticated session, fresh epoch, round, event direction
and kind, baud, and immutable captured word. The OFFER cache independently
checks its captured word. A new round retires the preceding cache; a new epoch
must never inherit it. The lab is intentionally a single round per connection,
with a direct state fence test for old rounds, not a session/reconnect manager.

Require bilateral feature selection inside authenticated setup before sending
any non-v1 frames. This lab models that as a local gate; it does not implement
a TLS capability exchange or establish the authenticity of synthetic IDs.
Never reinterpret an unexpected v1 frame as a receipt or silently downgrade
during an in-flight exchange. This receipt is distinct from the GBA's MULTI
readiness signal. Local successful write/flush does not prove peer receipt.

The final READY can be lost after local write. The negative test allows the
receiver to commit while the host still holds and refuses stale messages
after shutdown. No finite extra ACK resolves this failure model; preserve
uncertainty, stop the old epoch, don't replay after reconnect, and don't claim
rollback or cross-device atomicity. No timeout or production recovery policy
was chosen here.

Run with the same host mGBA source and static build as
`check-direct-loss-holdout.sh`, then `./check-direct-ack-lab.sh`. All four baud
rates exercise dropped ANSWER and RECEIPT, exact retransmits, false READY,
mutated word, baud, generation/epoch/session/round, duplicate READY, pre- and
post-release serial IRQ behavior and an explicit lost final READY control.
