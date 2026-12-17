# Native Link admission ownership
Run check-direct-link-ownership-jni.sh on a host JDK with exact Maker mGBA source (5013c5a), its verified pinned archive, and a PIC host mGBA build as used by check-direct-link-jni.sh. Export MGBA_SOURCE, MGBA_ARCHIVE, MGBA_PIC and JNI_HEADERS. No NDK or LLVM cross compiler is needed; the small authored A32 test cartridge is generated in the temporary directory. To compare prior Java against identical JNI and a newly opened identical fixture, set BASELINE_OWNER to the old DirectLinkOwner.java.

The test runs real direct.c, direct_link.c and direct_link_jni.c against pinned mGBA. It holds a native lock with the first Java owner, then offers a second owner on the same real core. It distinguishes rejection and disposes the rejected endpoint, maintains native save/load and solo-frame guards, and requires the first link owner to advance and emit MODE before voluntary release restores solo/save/load. The in-memory endpoints do not carry serial data between two players. This is host JNI, not Android, Bluetooth, Wi-Fi, USB or a pairing result.

The reconnect probe also cuts the underlying localhost TCP socket used as the
desktop carrier for the Classic SSLEngine adapter, after a real native offer
has reached the paused guest and before any answer is delivered. It checks
that both owners see the loss, the parked host does not advance or commit an
IRQ or response, and local saves work again. A separately approved LAN TLS
connection on the same cores completes its own exact transfer. This tests the
Classic stream and ownership boundary, not Android RFCOMM or a radio.

The silent-peer case leaves the authenticated TLS transport open and has the
guest observe (but not apply) the exact native clock offer. With an injected
owner timestamp, the host remains parked and keeps its save lock at 1499 ms.
At 1500 ms it reports a cable timeout, does not fabricate an IRQ, word, or
CPU cycles, and releases the save lock. The other owner observes actual
transport closure. A fresh, separately authorized TLS wire then completes
a transfer on the same cores. These are host tests, not radio tests.

The full receive batch at the deadline is tested separately: 15 ordered
current-epoch MODE events precede an actual native ANSWER in slot 16 on the
live authorized TLS wire. The host renders at exactly 1500 ms and accepts
that last item before expiry; both cores latch their exact words and IRQs
on the same once-approved session. This is a queue/timing test on desktop,
not Bluetooth or Wi-Fi radio validation.

The retained-wire menu test injects the previous epoch's round-one reply
while the replacement epoch is waiting for its own round one. The old reply
travels on the same authenticated transport and is drained without releasing
the parked CPU or raising a serial IRQ. The guest's new offer remains queued;
when the guest actually handles it, both native cores complete the new exchange
with the new word and without another consent.

A separate ordered-departure test queues the native guest's genuine ANSWER
and a fixture-scheduled MODE departure on the same authenticated wire,
before the host drains either. With both events in one receive batch, the
host must publish a frame with the preceding exact guest word and serial
IRQ while keeping the approved connection and Link save lock. Unlike a
carrier cut, the voluntary protocol notice does not invalidate the earlier
completed exchange. This case does not model a physical cable or radio.

The reciprocal guarded-guest fixture queues a genuine native OFFER then
a scheduled MODE departure on the same authenticated batch. Its SEND latch
was set before admission, so native accepts but defers the OFFER (phase 1),
unlike an already-started clock. The guest must not emit an ANSWER, latch
the remote word or raise serial IRQ. It keeps the approved wire and save
lock, resumes frames and announces only the next epoch. The host is not
rendered during this boundary, and stays parked without consuming a reply.


A separate ownership check opens an authored idle MULTI cartridge and runs its
first frame as solo. The guest attachment must assert RCNT.SI without changing
the other RCNT bits. Voluntarily closing the guest while the game remains in
MULTI must restore the exact driverless RCNT value, including clearing the
stale guest role pin. This compares native guest-visible register reads over
JNI, not a physical link or the timing of a transfer.

The authenticated TLS/JNI reconnect probe also checks the multiplayer ready
signal through both register views on both cores. The pinned mGBA lockstep
driver's `_setReady` sets both SIOCNT.READY and RCNT.SD; before this change,
Maker set only the SIOCNT view. The probe reads the actual emulated I/O
registers before MODE negotiation, after both peers are ready, after socket EOF,
after a fresh authorized reconnect, and after voluntary unlink. This is a
synthetic MULTI cartridge over loopback TLS, not electrical or radio testing.

For the ready-but-idle phase, the Classic stream is exercised with an actual
one-sided TCP FIN over authenticated `SSLEngine` streams, with no native word
in flight. The origin's read half is left open, forcing the opposite reader
to observe the FIN and retire its carrier. Both cores must reject further Link
work before accepting an A press, leave the native cycles, receive words and
serial IRQ unchanged, and return to solo/save access. A separately approved
Classic adapter of the same type then exchanges real native words on the same
cores. This does not exercise physical RFCOMM or a silent network partition.

A separately authenticated and approved loopback TLS wire is offered
to each busy owner in turn while the original wire carries a parked native host
clock. Both must reject and close only the contenders: the original offer
stays in its queue, the cores retain their serial registers and save/state
locks, and no contender callback fires. The original exchange still
completes with its exact words and serial IRQ on each core. Closing it
voluntarily restores save/state access. This simulates competing local
admission attempts, not physical Wi-Fi, Bluetooth or USB detection.

The silent deadline control also runs with one authenticated TLS ANSWER for
the wrong round arriving at 1499 ms. The real transport queues it, the owner
consumes it, and neither the native cycle counter nor save lock moves. At
1500 ms the pending transfer is canceled normally, without word or IRQ;
a separately approved fresh wire then exchanges words on the same cores.
This is a protocol-level host test, not a radio recovery claim.

A separate local unlink witness waits until the guest has completed its
native transfer and its current-round answer is queued on the host's
authenticated TLS wire. Explicitly leaving Link on the host must cancel
the parked clock before admitting that answer, without advancing the CPU
or creating a guest word or IRQ. Transport closure unlocks saves on both
sides, without rolling back the guest's completed word/IRQ. The same
cores then complete a newly approved exchange. This is not a radio test.

The retained-cable control uses two authored cartridges with separate B
(acknowledge serial IF) and A (host starts a clock) actions. Over one
explicitly approved localhost TLS connection both native cores complete
round 1, clear their first serial IRQ through ordinary cartridge
instructions, and then receive a fresh IRQ for round 2. Exactly one native
OFFER and ANSWER per round pass through their ordinary wire adapters,
even with identical payload words; the epoch, consent and save locks stay
unchanged. This is host evidence, not a test of either Android or radio.

The ordered guest-exit check also covers a clock that is already schedulable.
The guest fixture changes its actual SIOMLT_SEND latch (B) while retaining
MULTI. Fourteen same-epoch readiness messages, a real native OFFER and the
following ordered MODE departure occupy one complete receive batch. The
recipient must send the exact old-epoch ANSWER once, complete its word/IRQ, and
only then retire the native generation and announce readiness in the new epoch
on the same approved wire. The preceding deferred control uses the same shape
without arming the guest: neither the word/IRQ nor the answer is invented.
The departure announcement is a controlled transport input; neither witness
claims actual radio behavior or that the parked sender committed the word.
