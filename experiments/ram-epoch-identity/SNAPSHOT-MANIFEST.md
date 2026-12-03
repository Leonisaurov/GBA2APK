# Test-only identity-bound restore experiment
Run: bash experiments/ram-epoch-identity/check-manifest.sh CLANG TRUSTED_MGBA
with ARM GNU binutils, Node, Python and a JDK. This grows only the
fixture-local prototype; neither the normal compiler nor runtime files
change. The legacy runner still demonstrates the pre-mitigation hazard.

The minimum safe rule for legacy restore is to revoke the in-memory
image token before reading the payload, even on failure and on the same
Game object. Restoring normal state never conveys image authority.
Theme: the existing diagnostic format deliberately omits transient
fields. Earlier unsafe same-instance B→A yielded 118 instead of 9.

The alternate test schema records version, generated ROM SHA-256,
installer/ROM donor/live range/instruction-map descriptor fingerprint,
epoch ID and the complete legacy snapshot. A fresh test-owner signer exists only in the launcher JVM memory and
authenticates them together with HMAC-SHA256. The installer fingerprint
hashes validated original compile-time donor instructions. There are no
original instruction bytes in the runtime's placeholder/IWRAM shadow,
and the runtime does not guess an image from a raw RAM hash. The trusted
writer verifies the active ID, exact guest PC/Thumb mode and prepared
spans. The restore stages into a separate Game, validates saved entry
and all prepared bytes, and only then commits the same verified snapshot
bytes and republishes that image on this single-threaded test owner.
These tests intentionally snapshot only at bank entry.

Both modes validate fresh and reused A/B restore including a B→A replay.
Both refuse legacy re-entry. Authenticated and unauthenticated negative
cases must leave the original live snapshot byte-identical, including an
unchanged in-memory token. This includes testing a real envelope produced
from the other synthetic binary under the same test key, not only an
altered header or different signer. An authentic writer with the secret
is trusted to bind the actual installation; matching same-mode prepared
spans cannot distinguish manually re-signed different image claims.
This is not anti-replay, rollback prevention, secret storage, key rotation, concurrent or durable
Android state storage, nor a migration scheme for legacy saves.
