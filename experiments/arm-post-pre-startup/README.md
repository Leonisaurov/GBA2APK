# Original ARM post-read/pre-write startup witness

`fixture.s` and `fixture.ld` link a synthetic `.data` with a ROM load
address and a different, canonical IWRAM run address. The active ARM helper
advances the ROM pointer after a word read and the RAM pointer before a
word store, after biasing the latter by minus four. The synthetic guest checks
three original words and sentinels, a zero-size call aimed at existing data,
and a seven-byte call which copies exactly one word and leaves the next
sentinel intact. Its visible result is a green Mode 3 screen on success.
No title binary, title data or absolute-title entry is used.

Build with ARM GNU as/ld/objcopy, run nm -n on the ELF into `symbols`, then
run `node proof.js` beside `fixture.gba` and `symbols`. The test models an
isolated conservative admission contract after caller/section proof; it
doesn't automate this proof or represent a production frontend. It refuses
a residual size despite the guest's flooring behavior; a typed descriptor
cannot silently claim those bytes. Negative overlap/mirror/MMIO/overflow,
context/section and wrong-helper cases are rule checks, not actual execution
of arbitrary malformed loops. Oracle: mGBA libretro F10 all 38,400 green.
This does not exercise detached JVM lowering or fix any real title.

`bash experiments/arm-post-pre-startup/check-audit.sh` links an alternate
fixture with three literal register assignments before BL and exercises
the actual detached compiler. The audit identifies the exact ARM
post-load/pre-store range but reports ownership as unproved. Java
output is identical with and without the audit. The quick Node test in
`tools/tests/arm-post-pre-startup-audit.js` rejects overlapping sources,
aliases, remainders, wrong modes and modified helper opcodes.

`node pair-provenance.js` checks a separate synthetic contract for an
indirect context/callback pair. The events are assumed authenticated by
the caller; this is not a decoder, a PRNG implementation or authority
to lower any field for 2048. In the tagged source, `build.nix` obtains
`zig.hook` from the package environment, not a versioned compiler;
`default.nix` points at a Nixpkgs branch rather than an immutable
toolchain revision. A source-level seed does not prove the object
layout or even which library implementation the released binary used.
