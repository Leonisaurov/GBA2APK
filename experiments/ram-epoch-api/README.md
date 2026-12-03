# Staged ABI for exact executable RAM images

Run `bash experiments/ram-epoch-api/check.sh CLANG TRUSTED_MGBA`
with Git, Node, Python, JDK and GNU ARM binutils
(`ARM_NONE_EABI_PREFIX` if needed). No external fixture assets.

The runner applies explicit source patches **only** to temporary
copies of compiler/runtime sources, together before emission. It
supersedes the older staged test's textual Game bridge script, does
not postprocess generated Java, and adds no ordinary CLI option or
Factory dependency. A named runtime ABI is checked by generated Program
before **any** dispatch, including ordinary ROM startup. A runtime
without the bridge cannot compile this output; a bridge with a
different ABI fails before executing any guest operation. No variant
or fallback is selected on either failure.

The immutable generated descriptor binds the exact installer PC, donor,
destination, data width/count, register producers, ISA entry, code span
and digest identities. The registry accepts only generated instance
references, not raw indices, host-cloned fields, RAM data or digest
claims. Runtime has private pending/active references. Actual checked
immediate DMA completion can publish only its matching pending object.
Dispatch routes only through the exact active registered image and its
known translated PC/ISA selectors. Code overlap revocation remains
through physical IWRAM writes, bypass transfers and selective reset.
The JVM negative controls include a field-for-field descriptor clone,
missing old bridge, and mismatched ABI at Program.ENTRY.

Four independent mGBA versus detached Java checks exercise original
and structurally reordered/relocated callers, each with Thumb→Thumb
and Thumb→ARM donors. The synthetic ROM is deleted before running
Java. Four no-flag Java directories are compared byte-for-byte against
the unmodified compiler. No HBlank, persistence, interrupt re-entry,
Factory integration or Android claim.
