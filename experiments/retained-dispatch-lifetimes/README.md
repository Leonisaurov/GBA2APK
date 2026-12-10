# Two lifetimes for a retained callback, not a title fix

Run `node check.js` for an original vocabulary-only contract model.
It does not read or copy any title data, compile a ROM, or change
the compiler. Event coverage, publication authenticity, and the
device deadline are modeled inputs, not proved by this test.

There are two independent obligations. An **owner-epoch publication
receipt** says that a retired writer set the slot for a live owner,
task, and row. It is not the guest word alone. A **dispatch grant**
adds exact bounded entry/body/return, sampled phase, and a deadline
for this invocation. It is private, one-use, and expires on an
unexpected boundary, even if the publication can be independently
proved still valid. A genuine later dispatch over an unchanged owner
needs a freshly sampled grant.

A fixture should independently observe an actual retired publish, a
non-adjacent scheduler ingress, authorizing only the short counter path,
then real normal return; ensure there is no callable global private
entry. Inject an IRQ or FIFO boundary between grant and dispatch and
verify refusal rather than suppressing the event. After a demonstrably
write-free event, reissue only under freshly checked phase/return/liveness.
Once any IRQ, DMA, allocator, restore or opaque event might have replaced
a watched identity lane, revoke the publication itself. Do not preserve
it solely because the primitive callback bytes happen to match, and do
not carry it through unmodeled writes.

The retained-owner-epoch fixture separately covers alias, partial
write, same-value/ABA and reset invalidation. The scoped-leaf fixtures
separately exercise a next-block writer, framed return, one nested simple
callee, and a bounded FIFO deadline. Neither establishes persistent
owner-to-scheduler authority or closes a nested audio graph with mutable
targets. The counter path in this model is not authority for an active
audio path. No commercial game or hardware equivalence is claimed.
