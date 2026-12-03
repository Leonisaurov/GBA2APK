# Experimental four-geometry screenblock arithmetic

`JAVA_HOME=/path/to/jdk bash experiments/zig-screenblock-count/check.sh ROOT`

This source-only staged overlay verifies the exact Thumb consumer: load the
scene geometry, XOR a selector bias, mask/scale to a word offset, load from
the 4-entry table, then use 33 minus the count as the bound on candidate
screenblock starts. The table must match the geometry semantics as a unique
permutation by that XOR bias, and its range must not overlap instructions
or its literal. No table words are emitted: the returned count is computed
as (1 + (geometry & 1)) * (1 + ((geometry >>> 1) & 1)). The verified
code's actual order may differ from semantic [1,2,2,4]; the ROM audited
below has XOR bias 2 and physical order [2,4,1,2].

A retired setup in the same block captures the original enum before
masking, checks the proved live XOR bias, pointer and scaled offset,
IME off, stack and Thumb mode. A fresh dispatch revokes it. Out-of-range
original enums must fail even if the original mask would silently bring
the offset in range. Admission doesn't authorize reading a table span or
its neighbor. The no-cartridge test executes all four geometry cases in
one original generated JVM artifact, verifying exact allocation bounds
and denial of the word immediately after the table; additionally -1 and
4 are rejected before the bound is written. Static controls mutate
the scale, a table value, a code alias and the allocation subtraction.

Optional composed cold:
`bash experiments/zig-screenblock-count/cold.sh ROOT ROM` with previous
source experiments available in ROOT or supplied explicitly. Exact public
ZamGBA Tilemap Collision SHA-256
f475acec26630684dd7e4c534dffa5db8171c7154eb5e017f8cf0e40cbc1ce92
passed queue/palette/options/dimensions/opaque identity and the actual
64x64 allocation bound (33-4=29), empty profile, 128 blocks/one code
class, no runtime ROM. First next denied read remains the distinct
MapLayerData+0 TileSet reference reload, actual instruction 0x0800158a,
block 0x0800157e, fault address 0x08001b28. Its consumer branches
on null and then reads a tagged TileSet data field at +8; identity
permission earlier was not inherited. No target data or later resource
families are lowered. No F1, Android or default changes.
