# Effective-address shift family: expected RED before lowering

`JAVA_HOME=/path/to/jdk bash java/check-arm-static-effective-address.sh`
builds a synthetic cartridge, exercises an attached control, deletes it
and runs detached. Four positive checks fail in detached mode before
lowering: LSR with zero encoded amount (#32), ASR equivalent, RRX with
proven carry set, and ROR16 on a word loaded at byte lane 2. Each touches
the same aligned physical word; all four retain base/index and CPSR.

Two controls leave the retained scope. Opposite carry produces an
effective address differing by bit 31; the attached bus aliases it,
whereas the detached path must still refuse the unproved route. An
index mutation moves to the next physical word and produces a different
rotated result with ROM, but must not expose adjacent bytes detached.
The fixture prints all four red failures after executing both controls.
Do not include in a green matrix until the positive paths pass.

No instruction lowering or runtime changes; the separate x2 variant
where a shifted base is both operands is deliberately not in this probe.

The green subset is now
`bash java/check-arm-static-effective-address.sh --shift32-only`.
The separate proof admits unconditional no-writeback ARM word LDR with
LSR/ASR encoded #32. It requires a local unconditional MOV immediate
index, a PC-literal base plus at most ±1 locally proved adjustment,
and an aligned effective address equal to that original literal.
The emitted load guards exact base and index values. Its alternate
path reproduces zero/sign-fill shift semantics through the original
bus without retaining ROM. A conditional MOV is not a witness. There
are no game addresses or register numbers in the matcher restrictions
(beyond excluding PC and an aliased base/index). The full test still
reports RRX and general rotated-bus indexing as red; no carry proof
was added.
