# Structural, IME-gated OBJ palette lowering (staged-only)

`JAVA_HOME=/path/to/jdk bash experiments/obj-palette-structural/check.sh`
builds two original synthetic images with independent code and data locations
and independently generated color channels. Each compiles to one Java block
class plus a small helper; no image is provided to the JVM. The staged option
`--experimental-structural-obj <setup-address>` takes a *candidate* guest
address, not a grant. It validates the Thumb owner, count, literal sources,
halfword loop, exact OBJ palette destination, non-aliasing pool and strict
15-bit colors, and decomposes them to typed five-bit RGB channel arrays.
No game fingerprint, fixed game address or preexisting palette is authority.

At runtime, the generated owner retirement must see IME off and the live R5=1
before the setup can acquire authority. Cursor-dependent leases expire on
any deviating point, IRQ entry, frame entry, exit, non-Thumb execution
or IME becoming enabled. The branch condition and STRH remain in the
original generated code; the exact taken backedge renews the one-shot
LDRH. Tests compare all 256 colors and canaries, reject a real foreign
Thumb branch with the very same tuple, and reject both IME-on owner
entry and enabling IME partway through the executable loop even with no
actual interrupt. Generic cartridge reads still fail. The extra Game
code is applied only in the disposable overlay, never in the checkout.

A separate capped check used the exact public ZamGBA Tilemap Collision
(f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92),
empty profile, at candidate 0x080001f0. Compilation admitted the palette
structure, but cold no-cart execution with 96 emitted blocks and one block
class stopped before F1 at Thumb PC 0x0800190c reading 0x0800c5d3 from
the startup queue initializer. The palette was **not** reached and no
startup-copy proof, title-specific bypass, APK or emulator was supplied.
Nothing here changes production/default or proves the rest of a title.
