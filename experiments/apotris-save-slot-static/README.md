# Apotris classic save-slot scan: static witness

Run `node experiments/apotris-save-slot-static/audit.js /path/to/Apotris.gba`
with the exact public Apotris 4.2.0 4 MiB input pinned by the script. No
ROM is included or written. The optional next two arguments are an
existing compiler audit JSON and generated Java output directory. No
game, emulator, or APK is run.

The routine does two observed 32-bit loads per slot to test adjacent
format markers. Four addresses are one reserved extent below the 4,
8, 16 and 32 MiB boundaries. For the pinned ordinary ROM the first
word is erased, and the other three addresses are outside installed
ROM. The expected ordinary bus values are computed per halfword
lane, not by wrapping the input or fabricating a save match. The flashcart
mode readback is a different static plan.

Two independent shapes are rejected by the current exact matcher:
effective address expressed with displacement rather than compensated
base alone, and equality tests with reversed CMP operands. The latter
only claims equality-branch equivalence, not equivalent NZCV, so any
future generalization must preserve the actual translated comparison.
The former must prove effective address and retain exact load count.
Two deliberate active/nonerased save-region controls also remain
rejected; the diagnostic does not propose admitting those cases.

At e26f062, a bounded 12,000-block ordinary detached static translation
recognized eight slot loads but emitted none; budget was reached.
This does not identify a runtime blocker, show those sites are dead, or
prove they remain absent at a different frontier. Do not seed them from
recognition alone. If these are eventually emitted, any broader read
lowering must account for word observers and scoped resource overlay
semantics independently of identifying the slot.
