# Experimental OBJ palette retirement grant

Run `node experiments/obj-palette-retired-edge/test.js`. Node models the
private, trusted AOT dispatcher and two original relocated 256-entry typed
RGB555 arrays, with canaries and no game bytes. It imports no translator,
uses no image matching and is **not** a runtime feature or a JVM test.

The dispatcher must provide actual post-instruction snapshots and the taken
or fallthrough branch; the guest cannot invoke its private retirement or
IRQ/reset interface. Only the approved owner's exact retired fallthrough
may start the three setup instructions. After consuming the halfword lease,
the machine observes the real LDRH/STRH retirements, both cursor increments
and the counter decrement; only the exact BNE taken with the next valid
tuple renews the lease. Final fallthrough, a foreign edge, wrong width/mode,
repeated read, bad tuple, IRQ, or reset all clear the lease. Exact forged
tuples on direct and mid-loop foreign paths are denied, and a branch into
the setup without the owner's first fallthrough cannot acquire a lease.
The 256 test stores are performed by the driver, not this lease.

Product obligations: derive slot/owner and descriptor from the decoded
closed corridor; route exact instruction retirements and guest IRQ/reset
through a trusted generated private interface, including leaving frame or
state restore if it does not preserve the proof; preserve original
instruction/cycle and MMIO store semantics; verify actual generated Java
separately. The experiment does not solve those obligations or install a
flag/default. Its purpose is to distinguish a cursor tuple from dynamic
proof of entry and to exercise the minimum fail-closed state machine.
