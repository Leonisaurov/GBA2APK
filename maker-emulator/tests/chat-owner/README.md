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

## Stock game keyboard lease

The JVM owner fixture advances both peers through an accepted grant, supplies
exact-signature stage observations and adjacent authenticated field scenes,
then holds one mock guest's stock keyboard heartbeat for over 220 displayed
frames / 3.5 seconds. It checks no presence, core write, text read or ACK while
quiet, RETURN alone not delivering text, both newer field scenes before chat,
and one explicit outbox send. It also checks replay, the fixed 20-second limit,
close/reconnect with a new epoch, no negotiation and no contact. A remote
START can suspend the peer scene timer but not this guest's heartbeat watchdog.
The fixture does not exercise a real game ROM, a socket, JNI or Android.

## Attach rollback

The owner fixture closes the route before native arm, during successful or
failed arm, and covers failure with a live route and a healthy attach. Only
a successful arm followed by a known close is disarmed on failed attach;
it never publishes a menu or scene and cannot be disarmed twice. This
models EOF at the owner boundary, not physical network or JNI timing.

## Loopback: connection consent does not grant the game

Run `bash check-session-tls.sh` with a JDK and a Linux C compiler. The
harness uses the actual localhost TCP, pinned TLS invitation, profile
negotiation, framing and Player owner, with ephemeral keys and synthetic
guest callbacks. It checks cable refusal, different profile refusal,
separate in-game refusal, exact peer positions only after two-party
consent, one ordered chat receipt, real TLS EOF retirement and a fresh
connection without old consent. No external sockets, save writes, native
gameplay, ROMs, Android UI, BPS, or signing keys for products are involved.

The same real-authorized loopback run also covers one simulated in-game
keyboard session: idle position publication on both sides, confirmed
adjacency, quiet across more than 120 pulses, no gameplay presence or
text while typing, and exactly one confirmed outbox message after both
sides have published fresh positions. It does not exercise the original
cartridge keyboard or the Android UI.
