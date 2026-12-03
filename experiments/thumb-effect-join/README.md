# Bounded Thumb site join, diagnostic only

Run `bash check.sh SCRATCH_DIRECTORY` here with Node and ARM binutils.
The original synthetic branch has two MOVS producers for the base of a
single STR. It consumes the preceding experiment's raw Thumb halfword
and accepted-block capture, never comments or JVM/runtime state. Test
symbols identify the root and query only. An instruction graph is used:
both incoming conditional edges are explored even if the fallthrough
instructions share their first accepted Java block.

In the closed case, the diagnostic returns both original producer sites
and constants (16, 32), identifying the base as r4. It retains the
STR's separate byte offset (12); it neither adds that offset to the
producer values nor claims a usable address or object. In the dynamic
variant the right path ends in BX; although the query still emits and the
left producer still reaches it, the report is explicitly unknown. The
known candidate is diagnostic, not permission to ignore the unknown path.
These small constants exercise provenance only; the STR is not executed.

The analysis stops at the queried memory instruction. Missing, ambiguous
or unsupported sites, cycles, uncertain lowering and budget exhaustion
are also unknown. This is not compiler-wide predecessor closure, does not
track flags or arbitrary register effects, and cannot grant dispatch or
certify an owner.
