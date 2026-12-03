# TileSet identity-only experiment

Run `JAVA_HOME=/path/to/jdk bash experiments/zig-tileset-identity/check.sh ROOT`.
Optional second/third arguments identify prior option and map-dimension
source folders. The disposable compiler overlay adds a narrow hook after
a previously certified dimension read. It verifies the distinct canonical
TileSet identity load, automatic-placement path, scratch-slot save,
null test and four CBB equality checks. The owner is tied to the retired
dimension load, current descriptor/R2/Thumb LR/SP, mode, and IME off.
Only primary aligned nonnull ROM identities outside mapped code or cell
spans qualify here. Exact values are decoded as addresses, not ROM data.
Exactly one site can obtain the identity. Target contents and the
repeated MapLayerData+0 loads were not lowered.

One original no-cartridge generated JVM fixture tests the actual matching
and nonmatching CBB branches with identical vs distinct pointer values.
A separate actual Thumb LDRB of target+8 then fails at its precise address.
The test does not register any ROM fallback; the typed identity does not
grant target access. Bad alias/compare candidates are rejected before build.

Optional public cold:
`bash experiments/zig-tileset-identity/cold.sh ROOT ROM`
with the previous source folders available in ROOT or passed explicitly.
ZamGBA Tilemap Collision SHA-256
f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92
cold no-profile/no-cart at cap 128, one code class, verified prior queue,
palette, BG options and 64x64 result, then the canonical opaque identity
0x08009d74 stored in the real comparison slot. First subsequent denial
is not a TileSet target: 0x0800152c LDR [r2,r0] (reported block starts
0x0800151e) reaches 0x0800c5bc, a separate size-to-screenblock-count table
through literal 0x08001814. This experiment leaves it denied. At 0x0800151e
the earlier identity scratch slot is overwritten by a numeric CBB index.
Later fresh descriptor reloads and direct dereferences of the separate
TileSet structure (e.g. 0x0800158a -> 0x08001590) are not permission
by association. Neither tiles, screen entries, nor collision tables
are lowered or claimed. No F1, Android, ROM output or changes to default.
