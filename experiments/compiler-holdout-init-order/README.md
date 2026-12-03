# Independent compiler holdout: startup callback order and return

Run `bash experiments/compiler-holdout-init-order/check.sh ARM_GCC CLANG MGBACORE`
with Node, local GNU ARM binutils and JDK. The linker builds original
ELFs with two callbacks in preinit, two in init. The ARM caller enters
the same C Thumb walker compiled separately by GCC and Clang. Each
callback encodes its invocation in RAM; each loop must return before
the walker publishes its phase marker; the ARM caller publishes the
final marker only after the walker itself returns.

Seen with GCC 14.2.1 and Clang 19.1.7, mGBA completes both original
programs in one reference frame with exact ordered markers. The
detached JVM currently refuses the first table word for both, with zero
callbacks or phase markers reached. The special init-array catalog
reports zero sites/banks/targets; generic pointer discovery can emit
entry blocks without proving the consuming loop or activation.

GCC uses `LDMIA r5!,{r3}`/BL/BX r3 and a carry-clear entry whose exit is
fall-through; Clang uses `LDMIA r6!,{r0}`/BL/BX r0 and carry-set exit.
Both compare unsigned pointer bounds, advance one slot, call through a
veneer and branch back to the comparison. These are not the recognized
count-derived constructor template. A future general proof must bind
the two linked intervals to their actual pointer comparisons, cursor
advances, indirect target/ISA and exact call continuation, not bless
either array wholesale. An external reference validates semantics,
not Android behavior or physical startup; no production change.

## Opt-in walker experiment

Run `check-opt-in.sh` with the same arguments as `check.sh`. The linker
symbols only bound the synthetic scan; a small matcher independently
checks the two loop shapes, distinct aligned table spans, slot-level
Thumb targets, local straight-line callbacks and `BX LR`, plus the
veneer and continuation back to the unsigned comparison. The runner
injects the lowering only into the proved load addresses of its private
Node compilation and leaves original branches, caller links, register
increment and callback execution in place. Runtime guards require the
live upper bound, carry-clear comparison and exact (not rounded) slot.

The patched runner completes F1 with exactly the reference order, phase
markers and final return for both compilers; mutated branch direction,
wrong return backedge and nonreturning callback are denied by the matcher.
The JVM rejects neighboring/misaligned slots without changing result
or cursor. This is a bounded synthetic experiment, not global proof of
unique ingress, general constructor ABI or an instruction-timing claim.
The default compiler is completely unchanged; do not use externally
supplied ELF symbols as a production authority.

## ROM-root witness, no symbols

Run `check-rom-root.sh CLANG MGBACORE`. The linker reverses the tables
in ROM and moves both after a gap; the caller still runs preinit first.
The ELF is stripped and removed before any recognition. `--rom-root`
follows the header ARM branch, checks a canonical aligned stack literal
and the exact literal/return/BX boot caller, derives the Thumb runner
address and nominates bounded windows only from PC-relative literal
seeds. A unique pair of disjoint ranges must pass the existing walker
proof: unsigned comparator, exact +4 iteration, live upper/cursor,
callback veneer/leaf and return backedge. The implicit count is
`(end-start)/4`; no value from a symbol or independent raw table scan
becomes authority. A falsified ARM call link, two loops sharing the very
same range, and partially overlapping ranges of otherwise valid
callback slots all refuse.

This removes manual/symbol-derived bounds for the tested boot form; it
does not establish unique global ingress to either iterator, that
every candidate literal is reachable, equivalence for dynamic callbacks,
or start ownership in a general CRT. The boot bridge and two iterator
shapes are still deliberately narrow. Both bounds and the selected slot
stay live-guarded and production remains unmodified.

## Audited CLI without staging

The narrow ROM-rooted walker is also available from the normal Node
entry point with `--rooted-init-walkers`, `--no-cartridge`, an explicit
empty profile and `--audit <new-file>`. It applies only if the local
control-flow proof succeeds and no other lowerer has selected that
load. It seeds the exact returning Thumb leaves from recognized slots
and still executes the original branches, call and return. At the
load, the live bound, carry, exact aligned slot and disabled IME must
match. Runtime reads do not have a generic path back to ROM.

`bash experiments/compiler-holdout-init-order/check-cli.sh` uses a
small original assembled with GNU ARM binutils. It checks the default
audit remains unaffected, a terminal callback does not obtain a plan,
three lateral edges reject in the recognizer, and the actual JVM
replay gets through the first frame and rejects a bad slot or enabled
IME without changing the cursor or loaded register. No title data,
ELF metadata, Factory enablement or global ingress guarantee.

The Clang reversed-layout test also uses the audited CLI now. Its
bounded walker permits the balanced saved-R7 frame setup only with the
matching stack release and no bypass of that release. A changed stack
reservation is refused before lowering. This does not infer a general
calling convention.
