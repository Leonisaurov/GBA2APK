# Typed empty queue initializer (experimental detached Java overlay)

Run `JAVA_HOME=/path/to/jdk bash experiments/zig-empty-queue-init/check.sh`.
Needs Node, Python 3, javac with --release, and the checkout's existing
`experiments/zig-startup-long-copy/long-copy.js` structural donor. The
runner isolates compiler/Java changes, produces two original 2 KiB
fixtures with relocated sources, callers, helpers, destinations and
distinct budgets, then deletes ROM input before JVM execution.

The structural candidate offset is not permission. The proven caller
must define EWRAM cursors and extent and retire its exact BL; the existing
proof authenticates the long helper shape with matched reads, original
stores, branches, stack and return. The proposed resource is an exact
212-byte schema: 16 empty 12-byte descriptors, zero head/tail/count/used
u32s, and a positive u32 transfer budget in signed Java-int range.
Compiler verification rejects any nonzero record/state field rather
than copying it. The emitter keeps only the decoded scalar budget and
derives zero lanes and budget lanes by type, with no ROM byte array,
arbitrary span fallback, title fingerprint or game-specific budget.
The startup lease checks live destination/source/count, exact Thumb LR
and retired BL, allowed dispatch slices, IME off, each read's order,
index and width. Wrong control, IRQ, frame re-entry or return revoke
the lease. The test sees 52 advancing word operations, 216 original
store operations (including duplicated final quartet), exact 212
initialized bytes and both canaries, and denies bad LR/cursor/IME and
an injected identical tuple without a retired call. The lease keeps
original guest store order and does not provide transactional rollback.

The type of the copied initial resource and the local copy safety do
not prove anything about later consumers. No index/budget invariants,
concurrency, queue semantics or future writer exclusivity are assumed
or optimized here. When a later reader needs a proof this must be
established independently.

Optional cold witness:
`bash experiments/zig-empty-queue-init/check.sh /path/to/checkout --cold /path/to/author.gba`.
Tested public ZamGBA Tilemap Collision SHA-256
f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92,
empty profile, 96 blocks/one generated block class, no cartridge runtime.
Actual Thumb return 0x0800013b observed 216 original writes, all empty
fields and budget 4096. It then stopped on the distinct OBJ palette
read at 0x080001f6, source 0x08007b74, before F1. No palette option,
product code, default change, or source ROM distribution.
