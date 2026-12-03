# Static author-ROM milestone matrix

Run `python3 experiments/public-holdout-matrix/check.py` for the
metadata self-test. The matrix records exact artifact revisions
where known, the empty-profile SHA-256 and the pinned public ROM
identity, not a download URL or an included ROM. No builds,
gameplay, mutable HEAD approval, Android runs or CI changes.

- **Apotris 4.2.0 at 7eda298:** actual detached JVM Hold,
  Game Over / restart, and normal SRAM battery tests. The Hold
  and restart modes belong to the named gameplay runner; the
  separate battery recipe verifies F1450 to a new F400 process,
  65,536 bytes preserved, absent/erased controls, visual effects
  of the saved record, and rejection of truncation.
- **ZenF at 8597696:** empty profile, detached with zero runtime
  ROM bytes. F70 compares cold Continue to the no-SRAM control.
  At F140, movement on the saved tower board vs no buttons
  changes 76 localized RGB5 pixels. The active F70 and F140
  captures exactly match their historical active counterparts.
  This status ends there: it does not assert the full advanced
  runner, later inputs, or a complete game. The related
  advanced-input recipe is listed for context, not as evidence
  that it passed whole at this revision.
- **Snek v1.1, frozen detached build:** F198 Start, F231 Up, F295
  collision, F378 title, F498 restart, F532 movement, neutral
  still at title at F560. Independent normal-save control shows
  fruit grows four to five segments, records 8 vs 4, and a new
  JVM's new game displays those records at F240 from .sav alone.
  This does not show restoration of the old board. The frozen
  artifact's originating compiler revision is not bound, so
  null is intentional rather than substituting HEAD.

## Future local runner boundary

1. Capture a trusted artifact descriptor at build/selection time:
   exact revision, independently hashed ROM and profile, runtime
   mode, and a canonical hash of selected classes plus runtime
   resources. Do not infer the revision from working-tree HEAD or
   any identity from gameplay stdout. Keep artifact and test
   source identities distinct.
2. Run only the appropriate scoped probe(s) in a private
   disposable directory. Each established check must have a
   boolean in the result metadata associated with this measured
   bundle and canonical descriptor SHA-256. For future receipts,
   pin the exact probe bytes too: a related larger runner
   or reaching a frame number is not the scoped check.
3. Pass metadata only: `check.py --verify CASE ARTIFACT_JSON RESULT_JSON`.
   Artifact metadata has `descriptor` and `bundleSha256`; result
   metadata has `case`, `descriptorSha256`, `bundleSha256` and
   `checks`. The verifier rejects a different revision,
   ROM/profile/runtime/bundle, incomplete checks and frozen rows;
   success never promotes a static status or authenticates
   untrusted receipts. No logs or game outputs are checked in.
