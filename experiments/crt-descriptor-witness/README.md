# Fixed CRT descriptor walk: typed, closed fixture only

Run `bash experiments/crt-descriptor-witness/check.sh` with
`ARM_CLANG` (tested 19.1.7), ARM bare-metal `ARM_GCC` (14.2.1),
`MGBA_LIBRETRO`, and optionally `ARM_NONE_EABI_PREFIX`.
This builds only the original C/ARM sources; all linked images and
metadata are temporary. It does not use Apotris, Android, the production
decoder, or a runtime translation path.

The linked startup BL passes a verified literal pointer to a finite ROM
descriptor table. The verifier checks the two compiled walks
(Clang LDMDA and GCC LDMIA), the three exact field reads per active 12-byte
row and advancing pointer, fixed CpuSet mode/ranges, final zero row and
ordinary return. It forgets caller-saved register/condition facts after
SVC and checks what the compiled loop recomputes. This is a small offline
fixture verifier, not an ARM interpreter for arbitrary programs or a
guarantee about undocumented BIOS clobbers.

The evidence for source ownership comes from build-associated original
C field offsets and widths. GNU ld links them in an ELF-only witness
section; the GBA image has only .text and .crt. These locally built
field declarations are trusted for the test, not a mechanism to
authenticate unknown ELF metadata. The verifier requires exact,
nonoverlapping typed lanes and reads values only to compare effects
within the test. It creates no cartridge data, runtime code, or Game
resource replacement.

Both toolchains admit a two-word copy and three-word fill, and separately
admit the alternate control that copies one word rather than filling
three. mGBA independently checks the effects and return. Both decline
(1) switching fill to copy-three with only one word of owned source, and
(2) a source with a genuine untyped padding lane. In (2) the GBA image
is byte-identical to the complete fixture and mGBA also writes the
same values. The typed receipt changes because the independent source
layout evidence differs, not because the bytes happen to be zero.
No receipt is exported for either refused case.

For any future generalization, require independently attributable
layout/ownership, a closed descriptor domain and exact initialized
source semantics for every active row. Do not extrapolate this small
family to an unowned cartridge table, mixed executable/data banks,
arbitrary BIOS behavior, or Apotris's partially classified row.
