# Thumb-1 saved-link fixtures

The raw halfwords of 19 standalone fixtures express the independent contract.
Run `node verify-shape.js PATH_TO_ADAPTER [--call-summaries]`; without an
adapter this only inventories vectors, not a passing implementation.
The adapter receives one named candidate function with a symbolic entry LR
The closed-function caller must establish that the tracked SP neighborhood
is ordinary disjoint RAM, not memory-mapped I/O, wrapping or mirrored; the
proof does not model interrupt handlers or DMA altering the active frame.
and a symbolic entry SP. Offsets in `entry`, `extra`, and `bx` are bytes from
`base`; every extra entry starts with unknown LR and frame. The result is
`entry-link` only if all paths to the BX recover that same symbolic token and
the final SP equals its entry value; otherwise `unknown`.

Implementation design (audit only; do not replace the executed branch):
- State: normalized SP delta, per-register {entry-link, SP(alias + offset),
  unknown}, and a bounded map of stack words containing entry-link.
- PUSH orders low registers ascending then LR; POP and SP-relative LDR use
  those word slots. SP delta stays aligned/finite. A stack-relative halfword
  or byte store invalidates any overlapping tracked word. A disjoint exact
  stack-relative write is harmless. An unknown pointer write may alias the
  token and therefore kills it. MOV propagates symbolic identity; arbitrary
  arithmetic does not unless it is specifically proved as an SP affine alias.
- Use known instruction-level CFG and meet states by equality. Callers pass
  fresh entry contexts; fallthrough after an opaque BL cannot retain facts
  about caller-saved registers or words unless the callee is independently
  proved to restore SP and leave those words untouched. A BL suffix alone
  is not sufficient; incomplete direct edges, ambiguous alternate entries
  and branch-to-middle cases use unknown. Empty PUSH/POP must not be modeled
  as ordinary zero-word instructions on ARMv4T.
- Candidate detection may select adjacent POP/BX sequences for analysis but
  cannot determine return semantics. BX keeps real source register bit-zero
  and original instruction semantics; even/odd continuations are unchanged.
  An intentionally manufactured ROM pointer is a computed transfer, not a
  return, even if the program temporarily moves it into LR and uses PUSH.
