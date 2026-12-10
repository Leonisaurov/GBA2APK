# Thumb direct-frontier holdout (diagnostic, no scheduler change)

Run `bash experiments/thumb-direct-frontier/check.sh` with GNU ARM
binutils, optionally `ARM_NONE_EABI_PREFIX` and `GBA2APK_CHECKOUT`. The
experiment creates one original 256-byte ARM7TDMI input, captures real
phase-A receipts with an in-memory hook, and makes one fixed-cap Node
translation (48 blocks). The production ARM-only flag stays ARM-only.
No input, compiled output, or captured receipts are saved in the tree.

The check starts with the compiler's actual reset entry and validates:

- ARM-to-Thumb by an emitted adjacent unconditional LDR IP/BX IP
  veneer, an aligned immutable literal outside that sequence, exact
  destination bytes and a matching existing receipt. An odd value alone
  is not any kind of root.
- Thumb B, B{cond}, and complete BL using instruction bits, source
  mode, displacement, existing encoded-edge receipt and ordinary ROM
  bounds. A link continuation has no generic `auditDirect` receipt in
  this front-end; associate `directThumbReturn` with the same emitted
  paired BL and exact +4 destination. It is only a possible return.
- Thumb BX PC back to ARM using the actual emitted opcode and successor,
  architectural `(site+4)&~3`, and aligned ARM extent. It has no generic
  direct-edge tag here. The later path depends on a possible return.
- B can genuinely land on a standalone low BL half, whose exit depends
  on runtime LR. Do not treat that suffix as a complete BL or let its
  speculative fallthrough confer authority. A high BL half at physical
  EOF lacks its partner; it records only a sequential past-ROM exit.
  The checker conservatively refuses both categories as reserve entries.
- Unknown register MOV PC and a materialized address flowing to MOV PC
  cannot confer direct-frontier trust. The emitted decoy block even has a
  genuine tagged direct self-branch; the root walk still excludes it.
  A falsified tag on the preceding calculated transfer does not pass.

The holdout only compares already emitted endpoints and reports which
proof shapes are structurally eligible; it does not schedule pending
Thumb candidates or certify all routes. A future opt-in would need a
receipt from the authenticated predecessor plus independent target-byte
preflight at the normal decoded extent, exact pending mode key, and
revalidation on admission. It must not mark a possible-return route as
unconditionally executed, promote unknown LR splits from proximity, or
create any new entry for an out-of-ROM operand or continuation. Ranking
and measured displaced paths must be verified separately.
