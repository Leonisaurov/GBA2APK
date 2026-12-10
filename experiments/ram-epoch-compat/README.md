# Experimental exact-RAM ABI bundle compatibility gate

Run `bash experiments/ram-epoch-compat/check.sh CLANG` with Node, Git,
a JDK and GNU ARM binutils (`ARM_NONE_EABI_PREFIX` if needed). This is
a temporary **source** bundle, not an APK/Factory format. It emits one
original mixed-mode holdout with actual staged compiler/runtime sources
and ends after javac; no gameplay is run.

Trusted publication binds four independent versions (archive, runtime
ABI, identity, snapshot), ROM SHA-256, two exact image/installer digest
pairs, and sorted names and SHA-256 of every generated/runtime Java
source. It checks the generated immutable registry declarations against
the decoded donor/installer source evidence before sealing. Source
admission verifies whole staged sets before compilation and returns a
frozen in-process permit. The check uses separate original and candidate
trees; it never applies patches to the checkout or Factory. Missing or
old Game, altered registry bytes, altered manifest identity, mixed
build and unknown schema fail before admission.

An incoming snapshot header must use the same ROM, build and schema
versions, and either explicitly have no active image or reference
an exact published image+installer pair. Rejection is verified before
the isolated payload-decoder callback. The callback represents the
next validation stage, not a guest dispatch or a state mutation.
A valid header **does not** authenticate persisted state, prove
that an installer retired, restore a bank, or validate a payload.
A future loader must still do full staged semantic validation before
live mutation and revalidate actual active executable provenance. The
SHA-256 digests are compatibility identifiers, not a substitute for
trusted publication policy or authentication. The trusted policy is
kept out of incoming data and transient; no secret, storage policy or
rollback mechanism is introduced. Staging owns its private source tree;
the reducer does not promise protection from a concurrent host writer
between validating and compiling arbitrary external files.
