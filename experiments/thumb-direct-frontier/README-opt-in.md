# Narrow Thumb frontier opt-in (detached CLI experiment)

Add `--reserve-direct-frontier-thumb` to the existing
`--reserve-direct-frontier` opt-in. The latter's requirements
(detached Java, audit, and exact empty profile) remain in force. Default,
ARM-only, Factory, and runtime behavior are not selected by this flag.

The reset entry is still the ordinary ARM key. A receipt for adjacent
unconditional immediate LDR IP from an aligned ROM literal plus BX IP
can carry provenance to its existing Thumb successor only after it is
considered by the ordinary scheduler. Both instructions must belong to
the just-emitted block. The data word must be outside the instruction
pair, and neither the pair nor target may overlap the literal. An
odd pointer or a generic pc-derived tag is not enough, nor is this an
exclusive-runtime-target claim. The crossing itself never gets reserve
priority. Other bridges, including Thumb-to-ARM, cannot extend Thumb
priority in this version.

For trusted Thumb ancestry, only existing same-mode B, conditional B
and complete paired BL target receipts can use a reserved attempt.
Each source and destination is checked at the normal decoded ROM
extent; B/BL displacement and mode must match. Isolated BL suffix
targets, incomplete prefixes, calculated MOV/ADD PC, callbacks and
indirect destinations are excluded. No Thumb return continuation is
promoted in this first experiment. The original discovery and decoder
still handle these cases without experimental priority.

Run `check-thumb-opt-in.sh` against the patched checkout, with
`BASELINE_CHECKOUT` pointing to unchanged c56c89c and optional
`GBA2APK_CHECKOUT`/`ARM_NONE_EABI_PREFIX`. It builds one small original
assembly family (normal, direct B to standalone low BL half, and
non-approved interworking register) and compares three equal-cap
static outcomes. Keeps the original ARM-only and unflagged outputs byte
identical and records actual gained and displaced dispatch keys.
No game was executed. A real-title benefit or safety after displacement
is not claimed.
