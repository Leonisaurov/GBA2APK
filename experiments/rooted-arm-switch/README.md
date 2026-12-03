# CFG-rooted bounded ARM switch, proof stage only

Run `node experiments/rooted-arm-switch/check.js` from the repository.
The experiment builds original synthetic inputs in a private temporary
directory and runs the ordinary detached recompiler CLI in a test-only
adapter. No source or emission behavior in the translator is modified.

The adapter takes actual decoded instruction/edge receipts before the
ordinary speculative pointer pass and annotates first provenance.
The proof module walks only checked edges from the exact entry.
Absolute-word and relative-byte layouts each issue one bounded local
inspection at the observed ARM read and **do not** call the whole-image
switch or branch-page scan. It requires the rooted instruction corridor
and the observed unsigned branch/fallthrough, and requires each target
to have independent rooted code support. Known incoming interior
edges, mixed-mode overlap, declared ownership, stale/forged receipts,
unclosed transcript scope, unrooted or budget-starved targets all
withhold authority. A genuinely speculative-only switch gets zero
inspection calls.

This stage does not lower Java, change block order, or add case roots.
Its deliberately small safe edge vocabulary does not certify arbitrary
indirect transfers or mixed-mode entrances. In particular, a reachable
`BX r11` still appears unresolved, even when a separate local plan has
proof. `defaultReady` is always false. Product integration would need
authoritative, mode-keyed receipts independent of audit mode, actual
truncation status, a bounded policy for otherwise unrooted case targets,
and explicit tests of unresolved interior entrances. The test-only
adapter's phase label is not evidence of runtime or whole-ROM closure.
