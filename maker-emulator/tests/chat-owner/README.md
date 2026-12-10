# Chat owner host contrast

Run check.sh with Java 8-compatible compiler --release support. Two
owner objects run the normal invitation/identity/scene routing on one
serialized test thread, backed by strict fake Core and Link adapters.
Send is gated on exact chat profile, negotiated chat transport, a play
grant, fresh admitted field, native HELLO ACK and a same-map presence.
No guest outbox is read earlier. Each epoch/ticket attempts send once;
the guest ACK follows successful local transport send (not a recipient
receipt). Failed enqueue closes the owner and is not retried; same grant
and scene replay cannot surface a second notice. The once-only notice
queue is local to the owner and cleared on scene retirement. No
network frame can apply a checkpoint or write to native state.

The base adapter defaults deny until signed ABI7 and native outbox
methods are integrated. This check does not run native, a ROM, TLS or
Android and cannot certify any one of them.
