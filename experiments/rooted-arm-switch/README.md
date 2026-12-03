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

### Tentative table-conditional case check

If the original sequential guard is proved but some case keys lack an
independent root, the CLI can recheck a tiny ARM corridor from the exact
table entries. It does **not** trust speculative provenance, add a
dispatch entry, or mutate the base decoder. Already emitted entries and
instructions are only a runtime availability requirement. The bounded
worklist independently checks the immutable ARM words, follows direct
non-link branches (both arms if conditional), and accepts only simple
register-immediate MOVs until paths reach rooted code or a closed
worklist. New tentative branch and table entries are collected before
anything is lowered; they can veto any interior entry. An incomplete
tentative sibling prevents every newly recovered candidate from being
accepted. Indirect cases and missing dispatcher keys remain unsupported.

Run `check-tentative.sh` with the same toolchain as `check-opt-in.sh`.
Its standalone fixtures cover a formerly unrooted absolute table that
runs in 0-byte Java, a revealed interior transfer, absent dispatch
keys in a relative table, a candidate BX, a real 48-instruction proof
cutoff, and an incomplete sibling withholding an otherwise closed
candidate. See `armRootedSwitches.tentativeCases` and
`tentativeFixedPointComplete` in optional audit output: those reports
describe only this bounded scan, not a whole-program control-flow
closure. There is no default activation.

### Exact staging of missing byte-relative destinations

An even narrower experimental extension, `--arm-rooted-switch-staged-cases`,
requires `--arm-rooted-switch` and its usual restrictions. It can provision
missing ARM dispatcher entries for a proved byte-relative table, after the
bounded worklist and all known interior vetoes close. It uses the normal
compiler queue for only the exact missing addresses. The emitted instruction,
ARM mode, branch, continuation, dispatch-entry and newly decoded site receipts
must then exactly match the staged proof. Any disagreement aborts before
Java output. No runtime code discovery or opcode parsing is added.

`check-staged.sh` needs the normal toolchain plus `ARM_GCC` (verified with
ARM GCC 14.2.1). An original ordinary C switch compiled by GCC with a
relative LDRB table adds eight exact entries and executes without the ROM;
the negative adds a real branch from one candidate case into the guarded
LDRB and adds no entry. The runner also checks an insufficient real block
budget and deliberately corrupts an emitted receipt to ensure that the
compiler aborts instead of publishing Java. The test adapter never runs
in product emission.

This limited case walker does not accept general case code, mode changes,
unresolved indirect control, or unknown alternate entry. The option, the
factory path, and the ordinary default remain distinct.

### Clang ARM shared-tail holdout (diagnostic)

`check-clang-tail.sh` builds the same original ARM7TDMI C switch with
Clang 19.1.7 with and without `-fPIC`, and links both with GNU ARM binutils.
Set `ARM_CLANG`, `MGBA_LIBRETRO` and optionally `ARM_NONE_EABI_PREFIX`.
mGBA must produce 68 (odd tail), 37 (even tail), and 240 (guard), then
return. The current detached Java converter must fail closed; the absolute
route identifies the unsupported shared load, and the signed-word PIC
route is outside the current detector. These are expected baseline
failures, not playable-conversion evidence. No binaries are checked in.

### Optional signed ARM word lowering

`--arm-rooted-switch-staged-signed-words` additionally requires the staged
case and rooted switch flags. It changes only the original register word load
(and preserves its RAM/resource observer through `readProvedCartWord`), not
the subsequent ADD PC. It only queues bounded MOV-immediate/direct-branch
closures with an already certified dispatcher target at the shared tail.
No new unproved memory accesses or returns are enabled in staged blocks.
The richer shared-tail holdout above still fails closed.

Run `check-clang-signed-stage.sh` with `ARM_CLANG`, `MGBA_LIBRETRO` and
optionally `ARM_NONE_EABI_PREFIX`. Tests require Clang 19.1.7's layout and
verify an independent boot entry to the shared original tail; that entry is
not taken by the positive runtime probe. The test also compiles an
otherwise native-valid case with an interior edge (veto) and repeats the
first fixture without the independently decodable shared target (refusal).

### Closed-caller EWRAM proof for a richer Clang PIC tail

Run `check-clang-fixed-callers.sh` with Clang 19.1.7, GNU ARM
binutils, and an mGBA libretro core (`ARM_CLANG`,
`ARM_NONE_EABI_PREFIX`, `MGBA_LIBRETRO`). The original generated
switch contains an unrooted shared ARM LDR/TST/predicated EOR/ADD/STR/BX
tail. The fixture's actual boot calls two separately compiled C wrappers.
The adapter attests direct calls, strict immutable pointer producers,
the signed displacement table and every aligned effective address across
all eight selectors and the unsigned out-of-range branch. It also tests a
valid third caller, and rejects a non-EWRAM base, unaligned base, EWRAM
mirror, aligned base whose offset crosses into the mirror, and physically
overlapping footprints.

This is a closed-input test contract, not a general ROM or linker proof:
no external/indirect entries, mutable overlays, observers, DMA or IRQ
paths are authorized. The detached compiler runs unmodified and must
still report zero admissions. Running with this finite set of callers
does not show that the same tail in another ROM has these callers.
No Java source is changed or injected by the adapter.
