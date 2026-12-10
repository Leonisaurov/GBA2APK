# CRT lane additions do not close the descriptor chain

Run `node experiments/crt-plan-closure/check.js`. The fixture places two
independent contiguous copy descriptors in an original small ARM buffer.
It runs the real crtRegions/closedPlans shape recognizers via Node:
geometry recognizes both copies while strict typed admission is absent
for the opaque second copy. The separate comparison model then supplies
locally authored synthetic ownership receipts; these are not metadata
accepted from a user's ROM and do not become compiler plans.

Coverage is compared per immutable descriptor identity, source,
destination, operation and extent. An individual lane must be owned
by the exact row and must not borrow across a contiguous neighboring
source or destination. Additions are monotone: no earlier lane is
forgotten. With the first copy 8/8 and the second improving 4/8 to
6/8, the model keeps two missing lanes in the second row. Physical
sentinel presence and an ordered walk still do not close the terminal
edge, and the result is not eligible for an independent exit proof.

A positive hypothetical 8/8 + 8/8 qualifies only with the exact
two-row walk in original copy-before-next order and the distinct
zero sentinel. This is a structural prerequisite, not an actual
scheduler decision or proof that a runtime BIOS read/write observer
can be skipped. Failing controls include missing/reordered descriptors,
untrusted walker, malformed sentinel, same numerical range under a
different row/role, valid-sized ownership crossing the adjacent
copy, regressed lanes, and source drift. Reported byte counts alone
cannot distinguish these failures.

No runtime path, flags, Game resource, execution budget, admission
policy, compiler code or user data is changed.
