# Preflight grouped DMA control without a partial low-half write

Run `bash check.sh SCRATCH_DIRECTORY` with a JDK, Node and GNU ARM
binutils. One tiny existing fixture is translated; the Java probe
exercises actual Game MMIO methods and existing resident-RAM timed
DMA, with a local overlay and no default change.

The legacy 32-bit store to DMA CNT writes CNT_L before the CNT_H
write is rejected by the active-channel policy. The staging variant
checks CNT_H first, without cancelling anything, using a read-only
DMA startup query. It matches **the runtime's** existing address
normalization (word alignment and region nibble), including the high
alias used by the control. This does not assert that alias on hardware.
The word store remains grouped only at the admission boundary; allowed
operations still call ordinary halfword handlers in the same order.
The current CNT_L handler does not advance time or invoke a callback,
so the preflight and subsequent application run on the same Game owner.

A rejected active disable and a rejected high-alias active control edit
leave every IO byte, source/destination state, scheduler deadline/busy
and queue state unchanged and publish no word observer callback.
The transfer completes identically to an untouched instance. Pending
enable edits reject; pending disable still cancels using the original
commit path. Inactive writes still work, and an active write with the
same CNT_H retains legacy CNT_L behavior (it does not relatch the
running count). The legacy control explicitly shows the leak: rejection
with changed CNT_L.

This is not a general transaction for MMIO, an instruction checkpoint
or a snapshot safety test. It does not certify reentrant or concurrent
writes, arbitrary STR chains, non-DMA groups or hardware cancellation.
