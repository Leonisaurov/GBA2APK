# Staged exact IWRAM compiler and runtime experiment

Run `bash experiments/ram-epoch-source/check.sh CLANG TRUSTED_MGBA`.
Requires Node, Python 3, Git, JDK and GNU Arm Embedded binutils
(`ARM_NONE_EABI_PREFIX` if non-default). No pre-existing temporary
files, generated ROMs, or prior test outputs are needed.

This package touches no project compiler, Factory config, or packaged
runtime. The only entrypoint is the experiment script: it copies the
current source tree's compiler, required original fixtures, and runtime
into a disposable workspace. It checks and applies **staged-compiler.patch
only there**, then installs the matching Game bridge in a temporary runtime
copy before translating any fixtures. If changes in the checked-out
compiler or runtime make either bridge inapplicable it fails rather
than manufacture partial output. The staged-only compiler flag is **not
available on the checkout's CLI**.

Inside the staging area, the compiler consumes the typed installer
proof as it builds ordinary queued ARM blocks, records exact
installer/caller ownership, inserts the exact ROM continuation and
refuses missing blocks before Java emission. Its backend emits an
optional Program dispatcher; it does not modify already-generated Java.
Per-image Java has no embedded donor opcodes; actual donor effects are
translated in advance. Only the exact immediate DMA case is admitted;
this is not a claim about HBlank, snapshots, physical Android, broad
ROM compatibility or production support.

The runner builds original and relocated/reordered assembler layouts
with Clang C donors; each has Thumb→Thumb or Thumb→ARM replacement.
It checks detached JVM F1 against independent mGBA with the synthetic
ROM removed before JVM runs, rejects alternate incoming branch before
Program emission, and checks normal outputs against the unchanged
compiler byte for byte. Existing identity/invalidation controls also run.
