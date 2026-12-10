# Thumb DMA queue cost interval (conditional, no product lowering)

Run `node experiments/dma-thumb-budget-interval/test.js`. Uses actual Thumb
instruction words and the existing decoder; no game data or Android.
The two input branch locations must be verified from code (MOV #1 + direct
branch / MOV #2 + fall-through). This experiment does not establish that
these are the *only* inbound edges. From each recognized entry, the
masked unsigned size is <= the decoded mask (at most 65535), unsigned
LSR cannot increase it, and the final scale is at most <<2. Hence cost is
in [0,mask*4]. The following load/add/unsigned compare and HI failure
are checked from decoded code, including the non-flag-setting load
between compare and reject.

For a full invariant, establish the initial used=0 and immutable limit,
and assume at entry 0 <= used <= limit. The no-wrap condition is then
limit + costMax <= UINT32_MAX *before* the guarded ADD. Only successful
publication of the same checked pair maintains the invariant; a zero
reset also maintains it. An unsigned compare alone cannot notice wrap.
The arithmetic helper cannot certify the hypotheses from a caller's
numeric budget.

Local read-only witness, no cartridge bytes distributed:
`node experiments/dma-thumb-budget-interval/budget.js /path/to/author.gba 0x08000ab2 0x08000a88 0x08000ab0`.
For public ZamGBA Tilemap Collision SHA-256
f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92,
the matched branches bound cost by 262140; the conditional arithmetic
ceiling with its observed initial 4096 limit is 266236. There are
explicit used=0 stores at startup 0x080001ec and post-drain 0x08000ba0.
However, the publish at 0x08000af0 is fed by a fresh used load 0x08000aec
and ADD 0x08000aee, not the result examined by the guard. Between guard and
reload, 0x08000ae8 writes queue_base + 12*tail. This specific write would
overlap used at tail=17. Therefore the matching slice cannot grant the
invariant absent a proof of the initial and inductive tail bound and
all external writes/IRQ paths to both tail and budget words. Additionally,
the local DAD producer suggests a distinct range: 0x08000ad2-0x08000ad8
computes 0x06010000 + ((value & 0xffff) << 5), then 0x08000b02 writes it
to the record; this excludes EWRAM only for records proved to come from
this producer and the examined immediate DMA mode. The verifier deliberately
does not rule out other producers or claim proof of the actual invariant.
