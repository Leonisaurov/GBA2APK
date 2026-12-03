# OBJ palette copy: static ownership witness only

Run `node experiments/obj-palette-ownership-audit/test.js`. Two relocated
original synthetic Thumb fixtures and seven negative layouts check the
local body via the existing decoder. The inspector tests literal ownership,
transfer width, count setup, cursor motion and exact backedge, OBJ
destination, no code/pool-source overlap and BGR555 with the top bit clear.
Its result gives addresses, size and remaining provenance obligations;
it never returns colors or emits Java.

Exact author local read-only audit:
`node experiments/obj-palette-ownership-audit/inspect.js /path/to/author.gba 0x080001f0`.
ZamGBA Tilemap Collision SHA-256
f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92
matched the setup at 0x080001f0, LDRH 0x080001f6, loop branch
0x08000200 and exit 0x08000202. Its ordinary startup corridor sets r5=1
at 0x080001aa and does not change r5 before this setup. This evidence
does not prove alternate entries impossible. The exact source and palette
addresses and 256 colors do not authorize any generic ROM memory read.

A future lowering should use a locally retired owner edge after the three
setup instructions, check count/source/destination in the live guest
registers, and then authorize only the matching LDRH. Retire the original
STRH and cursor/countdown instructions. Accept a subsequent load only after
the exact preceding taken loop edge, not just when the guest registers match;
expire after exit, any foreign entry, IRQ or reset, and keep the normal
rejection for missing cartridge reads. A forged matching tuple after a
separate branch would pass a tuple-only gate; the retire token prevents
that. Preserve the normal store semantics (including palette timing) rather
than bulk replacement. Existing experimental traces are not a closure proof
or evidence on the newer default route.
