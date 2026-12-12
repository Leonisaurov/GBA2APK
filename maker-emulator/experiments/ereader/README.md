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
Player code. It does not verify retail-card decoding or Android. mGBA's internal scanner
state is not serialized by this pin.

## Repeat scan and local-file holdout

The lab authors two distinct local raw strips, verifies raw framing and an
independent expected SHA-256, then passes the checked bytes through the same
GBA core test. The SHA comparison authenticates these two author-known test
fixtures only; ordinary raw imports have no trusted expected digest and the
framing helper alone cannot reject arbitrary same-length damage. The gate
refuses truncated and oversized inputs by framing, and a same-length one-byte
mutation by the lab digest; refused files never reach the native queue.

For the repeat swipe, the synthetic guest programs height=2 through the serial
control register and requests scanlines through the emulated bus. Stock and
hardened variants both leave the second strip queued at an early SCAN rising
edge (scanX <= 0), and consume it only after raster progress makes scanX
positive and the guest starts the next scan. The dot markers distinguish
pending data from the live strip; flash contents do not change. The sequence
does not restart the cartridge or manually mutate scanner state. Production
should not force a scan or clear private scanner fields merely to report
success early. No UI, camera, image decoder, or commercial card is involved.

## Android result and emulation owner boundary (lab only)

`ExperimentalEReaderSaf.picker()` creates a single-document
`ACTION_OPEN_DOCUMENT` request with `CATEGORY_OPENABLE` and the local-only
hint; the latter is not a trust boundary against third-party providers.
`deliver()` accepts one content URI on RESULT_OK or cancels the outstanding
session-local token; it does not keep or re-open the URI. It hands the stream
to a non-UI, non-core executor and closes it after reading. Size is bounded
even if provider metadata is missing or inaccurate. A moved, unavailable,
revoked, or truncated document cannot reach the native queue. No manifest,
camera/storage permissions, persisted URI grant, or private disk copy is
required. A blocking provider retains the one reader slot until it returns;
cancellation discards bytes rather than assuming every provider can be
interrupted. An exception during open, reading, or closing retires the ticket;
retry needs a fresh selection and an old cancelled provider cannot enqueue a card.

Create one hand-off per core session; call `close()` before retiring that
session. The owner alone drains at a safe emulation boundary. Import reads
and hand-off are tested on the JVM; the SDK adapter is compiled, not run in
Android. The hardened native host contrast separately checks a wrong-thread
offer, one strip queued ahead, and a duplicate refusal while a prior offer
is still pending, using the real GBA core. A successful offer signifies
queued, not decoded or accepted by the guest; cancellation cannot retract a
card already accepted by the owner. There is no Activity wiring, production JNI glue,
Player publishing, commercial cartridge, or Android end-to-end claim.

## One JVM-to-native end-to-end fixture
With a pinned static position-independent Maker mGBA build and the host JDK
headers, run `MGBA_SOURCE=… MGBA_PIC=… JNI_HEADERS=… bash tests/check-owner-jni.sh`.
This connects the real bounded Java owner/import hand-off through an actual
JNI array copy to the hardened scanner, not a Java stand-in for its queue.
The synthetic cart receives two authored stripes only at the expected guest
bus edges, verifies distinct dots and unchanged Flash, and refuses a wrong
thread, ordinary cart, cancellation, invalid size, uniform strip or full
pending queue. Closing and opening a new core leaves no queued prior data.
JNI here is test-only, with no Android or Player JNI registration, no camera
or network, no retail card decoding and no manifest changes.

`EReaderPickerRequests` binds one Activity request code to the original core
owner and token. Recreated Activities must restore only the highest consumed
request code (save it in their instance state) and allocate a new request from
the same disjoint range; they never restore the pending owner or URI. Failed
launches retire their code; old, duplicate and wrong-owner callbacks cannot
queue into a replacement core even when its import token has the same number.
There is no wraparound. Retire the pending picker and close the old session on
core replacement. This is a host-tested routing contract and SDK compile only,
not a production Activity lifecycle claim.

### Disposable Android DocumentsUI validation

The isolated `android-lab` Activity uses the exact `ExperimentalEReaderSaf`
callback with a separate owner thread and I/O thread. It creates one synthetic
Downloads entry, checks a real Back cancellation, deliberately
holds an actual successful picker callback in memory, invokes Activity.recreate(),
then checks forwarding the old callback to the replacement's adapter does not
reach its queue. The test does not claim Android routes that callback to a new
Activity on its own. A fresh selection must reach the new owner exactly once with the
expected length and SHA-256. The optional native lab queues that one authored
strip into a pinned Maker mGBA core on the owner thread, consumes it through
the scanner's guest bus, checks the exact dot transition, then checks that
its synthetic SRAM has not changed. The host command
`bash android-lab/check-native-owner.sh` verifies the common JNI source with
the pinned static PIC build, `MGBA_SOURCE`, `MGBA_PIC` and `JNI_HEADERS`.
It refuses a late read after owner close, stale handle even on the same
thread, foreign threads, duplicate scan and ordinary carts. It also closes
a core with a real native strip waiting before its SCAN edge: an old delayed
edge cannot consume the replacement core's newly queued strip. A separate
fresh edge consumes it exactly once. Those split stage/edge witnesses are
host-test only and are not exported by the Android lab library. This is a lab
only, not a production Activity, permissions, camera, microphone or card test.

Run `python3 android-lab/smoke.py --self-test` for selector and trace controls.
Only the Android job may report
`EREADER_REAL_DOCUMENTSUI_NATIVE_SCAN_OK`. The job uses a throwaway
test APK and an isolated AOSP API 35 emulator; it produces no release or
workflow artifacts.

The Player boundary prototype distinguishes a pause while the same system
picker is open from starting Link or another operation that owns the core.
The former keeps a valid pending result but will not drain it into the
scanner until foreground again. The latter synchronously retires the
pending/read/ready ticket even if the busy flag clears before it returns.
The isolated Android Activity exercises the real lifecycle hooks; the host
JNI test drives the Link reservation signal in the seam, checks zero native
scans while ineligible, and one native scan after a fresh eligible import.

Actual Player integration must bind that signal from the first reservation
through transport release (LAN, Bluetooth and co-op), not just while packets
are flowing. The real game must decide when native SCAN occurs; the lab's
synthetic guest-bus test writes must never be called from Player. The Player
also needs a conditional native endpoint for the existing Direct core and
must define whether a native queued strip blocks Link or is cleared safely
before admitting it. This prototype adds no Player menu, native product
endpoint, camera or new permissions.

### Staged Direct Player queue-only lab

`bash direct-lab/check.sh` uses the hardening patch, Maker's pinned mGBA
`MGBA_SOURCE` and `MGBA_HOST`, and `JNI_HEADERS` for Direct co-op declarations.
It builds a disposable copy of the actual Direct sources; it neither changes
the Player nor installs a new APK. Its queue call writes no guest scanner
registers or frames. An authored ARM cartridge reads A and issues the first
scanner edge inside an ordinary Direct frame; no input or B did not consume
the strip. The core reports the expected dot and unchanged SRAM. It also
refuses queued/Link overlap from either order, duplicate and malformed raw
input, foreign caller thread, and ordinary cartridges. Link attach is tested
only as admission; no link packets, active-scan link policy, Android bridge,
real cards or production endpoints are tested.

The same staged Direct check now compares the previous pending-only Link
gate with a conservative pending-or-SCAN gate. The locally authored guest
holds Control0 SCAN high after consuming its queued strip. The old gate
would attach Link while that native scanner was still active. The new
guard refuses both Link and another strip without changing scanner state,
frame count, or SRAM. The guest's explicit B-triggered SCAN release admits
a later Link attempt even though the rendered dots remain cached. This
lab does not assume every retail title reliably deasserts the signal; a
product UI would need a way to explain and safely handle that state.

### Save-state compatibility gate (staged Direct only)

`bash direct-lab/check-state.sh` uses the same `JNI_HEADERS`,
`MGBA_SOURCE` and `MGBA_HOST` as the Direct scanner witness. It creates a
genuine checkpoint on an original minimal cart with the native reader
device, advances with a pending stripe and then reloads the checkpoint.
The unfenced build rewinds the guest frame counter but not the reader
queue. This is not a save-file parser issue: the pinned state format
does not capture the reader's pending input or its scanner state.

The staged core returns a distinct refusal from save/load before file
I/O whenever it has the native reader device, including with SCAN low
or while cached dots remain. A no-reader cart still saves and loads,
and cartridge battery export remains independent and byte-identical
during the test. This is deliberately stricter than the Link admission
gate. No Player UI dispatches the new result, and production's tracked
Direct sources are unchanged. A production opt-in would need to surface
this limitation (including automatic resume) until the full peripheral
state can be restored or the reader is completely isolated. No rewind or
Android verification is claimed by this host receipt.
