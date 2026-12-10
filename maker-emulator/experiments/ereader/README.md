# e-Reader import prototype (not part of Maker or Player)

This is not Game Boy Camera, and is not connected to Link. There are no camera,
storage, or network permissions; the passive helper prepares Android's document
picker with the local-only hint and reads the single selected content URI. It
does not persist permissions or copy into a shared directory. It accepts only
full raw strips of 1872 or 2912 bytes, bounded by reading at most 2913 bytes, and
rejects uniform payloads. This validates framing, not regional card or guest
integrity; the original e-Reader software decides whether it can read the card.

The patch targets the exact Maker mGBA pin `5013c5a96bc724178a7dcc2beac549a86068a828`.
It checks map/queue allocation, limits dot lookups to their row, and fully
initializes the temporary block in mGBA's compact codec. The latter is still
out of scope for import. The defensive patch isn't wired into native builds.

Before integration: apply the defensive patch to the pinned native build and
verify both Android ABIs; queue on the current emulation owner only after the
board reports HW_EREADER, disallow extra cards while one is queued, report
allocation failure, and defer release until actual e-Reader scan/acceptance is
demonstrated without changing unmodified titles. Use an authorized test cartridge,
not only this synthetic raw dot matrix. Recheck restore/cancel/lifecycle behavior
and queue lifetime. Do not wire Android photo/image parsing into this route.

Run `bash tests/check.sh` with the pinned source, host build and Android SDK
paths in the documented environment variables printed by the command.
