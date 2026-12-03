# Bounded Thumb callee register summary

Run `bash check.sh SCRATCH_DIRECTORY` with GNU ARM binutils and Node.
The symbolic subset operates on actual linked Thumb opcodes. It tracks
entry tokens for requested R4–R11, exact known SP, LIFO saved words, and
the incoming LR token. A straight-line candidate validates only at a
paired BX LR with balanced SP and the requested tokens unchanged.
Everything outside the bounded subset returns unknown; a failed request
can be narrowed explicitly to other registers and tested independently.

For proof, canonical physical EWRAM/IWRAM words are compared including
mirrors. A store to a live save word is rejected even if it might write
the same bytes. Known aligned disjoint stores are accepted by the local
CPU model; unresolved, non-RAM or non-word addresses reject. The original
GNU fixture restores selected low and high registers. The siblings omit
R10's restore or overwrite its saved word through a RAM mirror. Bad SP,
a frame crossing its bank and a different branch also fail closed.
This proves a bounded symbolic preservation relation, not an ABI rule,
asynchronous writer/interrupt closure, runtime authority or a game fix.
