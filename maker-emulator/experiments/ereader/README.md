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

## Guest-bus boundary in the host check

The check loads original minimal ARM fixtures (no BIOS or commercial ROM) into
the actual GBA core. The three stock override game codes are used only as
synthetic header markers. An ordinary code is the negative control. Both
scanner builds (stock and hardened) must copy a synthetic short/long raw strip,
leave it pending with scan off, then consume it only when the emulated guest
bus requests a scanline. The test checks the ready flag, a known dot and its
two neighbors, denial of an extra strip, and all 128 KiB of flash unchanged
after reset-time calibration. A fresh core starts with no strip. The in-memory
queue guard in the test is a deliberately one-shot acceptance contract, not
Player code. It does not demonstrate clearing/re-arming the scanner on the
same session; mGBA's internal scanner state is not serialized by this pin.
It does not verify retail-card decoding, Android or repeated software swipes.
