# Double Maze 1.2.0: provenance gate for a single CRT context pointer

The author tag resolves to d2e0583492263b48b807a43452f09d5bd6db4caa. Its
[Makefile](https://raw.githubusercontent.com/griches/double-maze-gba/v1.2.0/Makefile)
takes DEVKITARM from the environment, includes its gba_rules, builds
Thumb/interwork for ARM7TDMI, links against installed GBA/Tonc paths
and asks the linker for a .map. It selects no exact devkitARM or Newlib
configuration. The tagged
[README](https://raw.githubusercontent.com/griches/double-maze-gba/v1.2.0/README.md)
describes installing/upgrading the local toolchain, not reproducing
an exact package set. The complete tagged tree has no lockfile,
container reference, or build workflow. The
[gitignore](https://raw.githubusercontent.com/griches/double-maze-gba/v1.2.0/.gitignore)
excludes ELF and MAP. The
[official release](https://github.com/griches/double-maze-gba/releases/tag/v1.2.0)
therefore pins the ROM checksum but not the library ABI.

## Sufficient paths (any one, with common checks)
* Author provenance: an authenticated release statement binds the exact
  published ROM digest to the corresponding linked ELF/map and toolchain
  package/build identities. Verify relevant allocatable bytes/LMA and
  symbol/relocation boundaries against the shipped ROM.
* Reproducible build: acquire and pin official compiler/package hashes,
  gba_rules, linker script, libc archive/specs, libtonc/libgba and asset
  tool versions. Independently rebuild the exact tag and require the full
  final .gba hash, then use the resulting known-origin linker metadata.
* Binary-only: find an independently reached literal/constructor or
  explicit object descriptor that anchors the same canonical context
  start. Two downstream uses of the getter are one address source,
  not two. The known malloc/errno paths establish role and mutation
  but do not independently anchor that start.

For any route, require exact top-level pointer object and initializer
target at a unique context start, within the closed CRT copy, with no
noncanonical mirror, cycle, interior relocation, duplicate owner or
clipped target. Bind the special initializer to the exact load/store
cursor and caller, leave mutable errno and all later logic untouched.
Do not bless adjacent words, FILE pointers, or the rest of the ABI.
Untrusted third-party ELF metadata by itself is insufficient, even
if extracting its loadable bytes reproduces the ROM checksum: symbol
and debug metadata can be replaced without altering shipped bytes.
No game build or execution was performed for this evidence pass.
