# Potential Thumb BL returns in the bounded frontier

This extends the **opt-in** detached/empty-profile audit scheduler only.
Supply `--reserve-direct-frontier --reserve-direct-frontier-thumb
--reserve-direct-frontier-thumb-returns`. The earlier flags, default
discovery and Factory behavior are unchanged. The scheduler still runs
the same decoder with the same count limit: priority can displace
other blocks and cannot fix an omitted or untrusted upstream caller.

A trusted Thumb block may offer its existing continuation to the
potential-return lane only when the ordinary emitter kept the complete
ARMv4T BL pair, wrote the exact next Thumb LR, and emitted a same-site
encoded callee edge matching the displacement. The continuation must
be precisely the next halfword after the pair and within the ordinary
decoded extent. Standalone suffixes, dangling prefixes, substituted
calls, malformed continuation entries and untrusted ingress cannot
gain reserve priority from this rule. The ordinary callee and
continuation aren't changed. A potential return isn't an assertion
that the callee terminates, returns in Thumb mode, or reaches the
continuation at runtime.

Run `node experiments/thumb-link-frontier/check.js` (Node only; the
fixture bytes are generated locally). For byte-for-byte compatibility
of the older experiment, optionally set `BASELINE_CHECKOUT` to a
checkout before this change. Two fixture layouts exercise opposite BL
displacement signs and both alignments, at a ceiling of 32 blocks.
Each gains the expected continuation and its encoded descendant at
an equal cost of two displaced deep-chain blocks. Three counterexamples
probe split BL, a suffix at the resume address, and untrusted ARM entry.
This is scheduling/coverage evidence, not a game-execution result.
