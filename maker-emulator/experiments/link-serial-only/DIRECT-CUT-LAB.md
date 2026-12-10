# Final READY and an inactive peer

Use the same host dependencies as the receipt lab, then run
`./check-direct-cut-lab.sh`. No external network is needed:
these checks use real host mGBA serial state and a synthetic owner mailbox.

**Policy proposal:** when an authenticated cable lease breaks, do not resume
an uncertain serial round, even if the new socket reports matching
generation and sequence. If both sides opted in, idle/next-round claims on
the **same continuously ordered connection** can detect disagreement;
they are not permission to replay anything on another connection. v1,
unconfirmed or mixed capabilities must never emit the experimental messages.
The lab exercises the opt-out decision only; it does not implement
a codec, a resume frame, socket negotiation, or a fallback handshake.

On EOF, explicit unready, or a local transport timeout, enqueue a terminal
signal to the same owner as core stepping. Retire the lease before applying
more queued packets or advancing the next slice. Cancel the native driver
once, fence old activity generations, leave committed words/IRQ alone,
discard unpublished transfer completion, and restore ordinary solo stepping.
Never wait for another app ACK after peer death. Rejoining is a **fresh
invitation/handshake and new lease**; a fresh cable cannot repair in-game
desynchronization caused by the old one. No automatic retry after an
uncertain commit or rollback of persistent game changes.

Three native cuts, at one representative baud (four are covered by the
existing receipt lab):

- READY dropped, cut one native cycle before receiver serial completion:
  neither side receives a manufactured IRQ on detach or solo stepping.
- READY dropped, cut after receiver completion: its previously committed
  words and IRQ survive while the host never receives them. A speculative
  successor cannot repair this asymmetry.
- Bilateral release succeeds; the host actually enters round 2 just before
  learning its peer is inactive. Round 2 parks; late round-1 READY cannot
  release it, terminal handling clears BUSY, preserves round-1 result words
  and does not fabricate a round-2 IRQ. Fresh generation accepts attachment
  without admitting old native events.

This is evidence for bounded teardown at the owner boundary, not a promise
that any game recovers its own menu/progress after a cable cut.
