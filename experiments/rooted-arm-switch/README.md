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

## Real compiler opt-in

`--arm-rooted-switch` is an independent, optional compiler route for
ordinary detached Java. It requires an explicit empty profile and
cannot be combined with the broad ARM scanner or experimental CPU
timing/checkpoint modes. The existing generic pointer discovery is
not changed; it cannot confer authority in this route. The option
takes mode-keyed receipts from real emitted blocks (independently of
whether `--audit` is selected), checks the observed ARM corridor, and
only lowers if the existing case keys are already rooted dispatch
entries. It adds no new target seeds or ROM-wide ARM scans. Known
alternate interior edges veto a plan; decoder budget exhaustion,
declared/observed profiles and emit conflicts fail closed. The audit
preserves unresolved original transfers and reports a distinct
`armRootedSwitches` section with `defaultReady: false`.

Run `./experiments/rooted-arm-switch/check-opt-in.sh` with GNU ARM
binutils, Node and a JDK (`ARM_NONE_EABI_PREFIX`, `JAVA`, `JAVAC`
can override tools). It exercises absolute and byte-relative tables
on original assembled programs, checks compiled Java with an empty
cartridge, and verifies a real inward branch rejection, an unresolved
BX, an unproved profile, audit-free parity and a real decoder cap.

Unknown indirect entrances, unmodeled mode crossings, boot paths
whose targets lack independent dispatch authority, broader toolchain
coverage, and runtime effects beyond these fixtures are still
unproven. This option is not enabled by the Android factory or the
normal CLI path.
