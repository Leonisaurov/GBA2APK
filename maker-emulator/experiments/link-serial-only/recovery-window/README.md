# Generic Link: conservative fresh-epoch recovery policy

Pure Java owner policy extending the evidence from the native
[cut harness](../DIRECT-CUT-LAB.md). If an old transfer was interrupted,
including uncertain final READY, there is no automatic recovery of that
epoch. Do not replay a serial record, chat, gift or game state. This model
does not add message formats or any Player path.

A future caller may retain a short opportunity only for a pre-existing
bilateral, idle fence on the old socket, no pending or queued work and no
stepping since that fence. The positive case authorizes exactly one
**new empty** epoch, with the same authenticated peer/session, fresh
approval, matching fence and both owners idle; it does not resume native
state or imply the game's own ability to re-enter Link. Cross-peer,
cross-session, duplicate, changed fence, uncertain commit, explicit
disconnect or expiration refuse. A reader/writer stall within the old
lease is a different case and not affected here.

Run `bash check.sh`. The fixture supplies the identity and owner-boundary
assertions, so this is **not** TLS, Android or native serial evidence.
Independent next holdout: tie the decision to two exact paused native
owners with a fresh pinned TLS capability, old socket severed, and
assert the first genuinely new serial transaction uses only fresh-epoch
bytes. Prove the final-READY cut cannot pass that same entry point.

`bash check-native.sh` reuses the pinned host mGBA static build and exact
two Player JNI owners. It closes an initially unstepped, authenticated
loopback cable at a synthetic idle fence, attaches a second pinned socket
with a fresh invitation, provokes a delayed typed callback with a legacy
payload epoch/round that numerically matches the new connection, and
attests the experimental outer lease's provenance rejects it before the
native owner. Both unchanged cores then complete eight authentic serial
transfers. The independent negative retains the real guest's first
ANSWER before it can reach the host, observes a pending first native
round, and proves the pending flag refuses admission and no result is
invented during teardown. The older final-READY cut evidence is covered
by the separate native receipt lab, not emitted by this v1 socket test.

The new socket really authenticates with certificate pin/new token and
approval callback. The shared session/fence identity and aged callback
delivery are controlled fixtures, not new negotiated protocol fields.
No Player enablement, radio or Android evidence follows.

### Final READY: actual owner barrier and native interrupt evidence

`bash check-final-ready.sh` reuses the native cut test and links its
sanitized measurements to the Java admission rule. The experimental
in-memory host mailbox loses the final READY after the guest's local
write succeeds. One cut is just before the guest serial interrupt and
the other just after its native commit. In both cases the old host
remains behind its release barrier with no IRQ. The same-peer,
same-position retry is refused in both cases from these measurements;
the C test additionally proves the guest's already-applied IRQ is
left intact, no new IRQ is invented on the host, and old READY cannot
enter a fresh native generation. This is real host mGBA with diagnostic
RECEIPT/READY, not a released v1 wire feature, authenticated READY
transport, phone test or radio proof.

### Reauthorization on the current pinned TLS carrier

`bash check-reauthorization.sh` uses real loopback sockets and the current
`DirectLanTls` (not a mocked success). It authenticates an old invitation,
then addresses a new listener with the same exact test certificate but the
retired token. TLS pin alone is not sufficient, the obsolete token cannot
reach the host prompt, and that listener cannot be used again even with its
correct code. Recovery must not repeatedly reuse the spent invitation.
A wholly fresh listener/token and explicit approval can open one empty
epoch in the policy fixture. A proper fresh token with visible refusal
still cannot authorize it; the test owner makes rejection terminal.

Authenticity of the new transport is real here; the past/next logical
owner fence, current session identity, and approval decision source are
fixtures (there is no Android UI in this test). It adds no wire format,
recovery attempts, Android or radio validation to the released Player.

The same carrier holdout also pauses the old host's real TLS approval
callback, explicitly closes that attempt through `Host.close()`, and
confirms its guest cannot finish authorizing. A newly issued and
independently approved invitation succeeds before the old callback is
released. The old callback then returns true, but cannot hand off its
socket or reauthorize the canceled window; the replacement can still
exchange bytes both ways. This models local owner cancellation during
reauthorization, not a silent radio failure, literal Android dialog,
or resumed GBA gameplay.

The receive-side holdout additionally polls one complete typed event
through the released `DirectLanWire` on pinned TLS. For the next event it
flushes each of the 15 nonempty proper prefixes and closes that socket.
The old wire retires without handing off a partial event. A separately
approved socket sends the complete event at the same numerical epoch and
round and gets only its own word. Outstanding old serial work is supplied
to the experimental admission policy as fixture evidence and declines
continuation. A received wire event is not a native IRQ or a remote
commit acknowledgement. No resume or fragment migration is enabled.

The stronger asymmetric native cutoff drives both actual owners until the
guest program observes and clears the first serial IRQ and verifies all
four multiplayer registers. Its first ANSWER is retained at the
sender's channel boundary and is never given to the old TLS wire.
The host remains natively pending with zero completions while the guest
has committed exactly once. After local cut neither the native teardown
nor the conservative recovery policy invent a host completion, roll back
the guest completion, or allow reentry across the uncertain boundary.
Neither side's observation is a new peer-commit protocol.

The synthetic firmware can also be compiled using the project ARM
`agbcc_arm` (`GBA_AGBCC_ARM`) and GNU ARM binutils (set `GBA_BINUTILS`
to the full executable prefix, e.g. `/usr/bin/arm-none-eabi-`) when the
Android NDK's LLVM is unavailable. The default LLVM path is unchanged.

A distinct cutoff pauses both authentic owners just after observing the
first native IRQ and expected serial data, and severs that pinned TLS
carrier without recording a bilateral idle fence. Both local observations
survive exactly once and neither core is stepped by teardown. A newly
pinned channel with one and then two fresh synthetic witnesses does not
supply the missing earlier seal, and the policy also refuses when pending
work is independently declared. A wrong pin is rejected before the approval
callback. The witnesses are test values, not a negotiated or shipped
commit protocol; both results being visible is insufficient for game resume.

The native holdout also exercises a retained bilateral idle boundary, not just
observations after a lost one. Both stock synthetic cores finish four cable
IRQ/payload checks and leave multiplayer mode. Each owner freezes on the next
idle stage, verifies the same complete four OFFER/ANSWER pairs in order, and
exchanges fixed, role-tagged witnesses over a separate pinned/authenticated
TLS sidecar *before* the original serial sockets are cut. The lab binds both
sidecar phases to a fresh per-pair nonce and to the exact observed transcript
boundary. It requires both witnesses to finish before inducing the cut. Each
owner retains its own one-shot recovery window. No detached queue may be
imported or replayed; retained serial work is refused by the policy check.

In independent runs, a fresh but wrong lease leaves both cores paused with
four IRQs; a matching next lease permits the same two owner/core instances to
start an empty cable and exchange exactly four additional words (eight total,
single boot, no extra IRQs, local SRAM unchanged). The witness wire and
coordinator are test-only, unrelated to the released serial wire format.
The synthetic transcript tracks the exact transfer payloads, not arbitrary
pending socket messages or a distributed consensus protocol. It does not
prove Android, physical radio behavior, or resumability during a transfer.

A separate handoff-race fixture allows a real solo-frame callback on only one
core *after* both owners negotiated the correct fresh epoch and *before*
either binds it. Old Link teardown has freed the native lock, so this really
advances cycles and the synthetic guest's frame counter (up to two video frames
when the first stops at a raster boundary). A last role-bound
vote rechecks local cycles, completed IRQ count and idle stage; either
player's negative vote prevents both binds. Both sides keep their actually
observed state (no rollback, extra IRQ, or SRAM write), and the old admission
is spent. This test injects the callback on the owner thread, once for each
role. It is not a general race-proof handoff or a protocol change: the test
owns both threads, fixes the injection point, and exchanges votes only over
the existing test sidecar.

`RecoveryProcessHoldout` drives the same synthetic carts through two actual
JVM processes, each with its own Direct core, owner, recovery lease and
monotonic clock. A private temporary directory is used to introduce the
loopback listeners, not for sharing state, progress or recovery decisions.
Each phase's votes cross the authenticated TLS test sidecar. The clean
control reaches four old plus four new IRQs without a reboot. An
independently delayed host runs past its local recovery window while the
guest still approves its copy; neither binds the new cable. A second
case cancels the guest's lease after fresh transport authentication:
the host still approves locally but neither binds. Both refusal cases
leave each separate core at four IRQs and preserve its own SRAM; the
disposed lease cannot be reused. No production code, transport framing,
Android or physical radio behavior is tested. The fixed timing and
explicit final vote are not a proof of distributed consensus or recovery
under arbitrary partitions.

The runner generates a new password and certificate for each invocation.
The key tool receives only the path of a file in the private scratch
directory, and JVM workers likewise receive only the key path. The harness
checks its own worker commands and output for accidental disclosure before
printing results, and cleans the scratch directory on completion or a
handled interrupt. This is a disposable fixture, never a product signer.

The independent-process runner additionally cuts the freshly authenticated
cable after both accepted the next lease, before any packet reaches the
owner wire. One side provisionally binds without running a frame; the
other is held for 60 ms (host) or 160 ms (guest), revokes the transport,
and cannot bind its closed endpoint. The bound process observes real
TLS EOF on the serial channel and retires without calling send or poll.
A separate test sidecar synchronizes the injection and records both
refusals, not a production feature. Neither core advances from the four
old IRQs, neither reuses the spent lease, and both keep local SRAM.

A later independent-process cut transmits an actual initial `MODE off`
packet over the fresh TLS serial wire. One cut is after TLS decode but
before the receiving owner polls it; the other is after that owner
polls it. The test holds its response off the wire so the original
sender does not see it. The owner that ran a video frame may already
have advanced locally; teardown preserves that post-attempt position
instead of restoring the old point, while both original four IRQs and
SRAM remain intact. Neither transfer words nor a new IRQ are credited.
The pending MODE or held reply is discarded, the closed channel cannot
bind, and the spent recovery grant cannot replay. No general resumption
after early traffic is claimed. The test sidecar sets the cut points;
this is not a new production handshake or behavior for arbitrary loss.

The first *data* holdout goes beyond MODE and runs the next genuine GBA
multiplayer transfer over the reconnected TLS serial wire. A new OFFER
reaches the guest and its native IRQ completes. The guest's ANSWER is
accepted by a test-only queue but deliberately held off the wire; the
host remains waiting. After the injected cut the host keeps its four
old IRQs and prior SRAM payload byte, while the guest keeps five IRQs
and the new received-word SRAM payload byte. The separate local SRAM
sentinels are unchanged. No further cycles, synthetic completion, or
rollback occur at teardown. The held answer is discarded and the old
permission cannot be replayed; unequal confirmed progress does not
create a second recovery seal. This does not reconcile the two games
or demonstrate automatic continuation, Android, arbitrary network
cuts, or a production protocol.

A separate second-connection cutoff forwards the first new OFFER *and*
ANSWER over actual TLS. Two independent cores each reach their fifth
native IRQ and retain the new payload in their own SRAM; no sixth word
starts. The sidecar reports observations for the test, but no new idle
seal has been committed when the serial socket is cut. Both cores retain
the fifth IRQ and exact pre-cut counters. A third, freshly authenticated
TLS connection compares the equal observations and still obtains no
admission: equal counts cannot recreate a missing pre-cut seal, and the
old grant is already consumed. No core is attached on the third
connection. This is a test policy, not a production acknowledgment
protocol or a proof of automatic recovery.

The positive third-cable control builds a synthetic cart with 4, then
1, then 3 native link transfers. On the second socket, the test verifies
the one real OFFER and ANSWER, both fifth IRQs, and both actual exits from
multiplayer mode. Before the cut, role/nonce/epoch/boundary/payload-bound
receipts are exchanged over the authenticated test sidecar and both
owners close the receipt exchange. Only each process's retained local
seal can authorize a third TLS cable; three fresh words with distinct
values/rounds produce IRQs 6–8 exactly once with single boot and unchanged
local SRAM sentinels. A negative case lets the guest genuinely receive
the host receipt but loses the reciprocal one on EOF. Both cores keep
five IRQs and the exact data, but neither opens a third native cable;
reconnecting the sidecar cannot create a seal. This is a deterministic
host-side protocol fixture, not production authentication, Android, or
a distributed consensus guarantee.

`check-owner-activation.sh` is a host-only proposal for the Player's
UI-to-owner activation boundary. The existing `DirectActivity` callback
only opens a *new* cable after panel approval and a transport reservation;
it has no separate recovery entry or corresponding decision token.
The proposed entry treats an authenticated remote offer as a prompt,
not permission to start. It binds the locally reviewed candidate and
channel to the sealed peer/session/role/next epoch/boundary. It then uses
the real `DirectCableAttempt` reservation and checks the exact
foreground Activity, owner, core generation, transport, pause state,
and current capability/permission generations again in the owner queue
before calling the real `DirectLinkOwner.start` with a synthetic native
core. Stale aliases cannot close an already accepted channel; a stale
callback cannot retire a newer reservation. Expiry, mixed owner,
disabled or revoked-and-restored capabilities/permissions, replacement
Activity, transport, failure to enqueue, and local rejection prevent
activation. No send/poll/frame happens on this path. The test uses
synthetic identity and lifecycle observations: it does not assert
races inside Android, hardware transport, effective native permission
listeners, or a currently shipped recovery flow.

`check-activity-sdk35.sh` builds no APK. It stages the exact Player
activity in a throwaway SDK 35 source tree, then inserts a laboratory
handoff entry on its real Handler owner. Only an already-sealed, paused
Wi-Fi fixture may call it; a stale owner execution generation also
refuses. It adds a local dialog (authentication alone is insufficient),
holds frame/slot operations only during the pending decision, and
retires it from the existing pause, destroy, stop, consent disable,
and permission callbacks. No ordinary panel or Android intent calls the
entry, and neither the normal Player source nor the prior SDK lab runner
is modified. This proves compile-time integration, not Android execution.

`MAKER_RECOVERY_ACTIVITY_ONLY=1 bash check-native.sh` executes only the
new handoff cases, using the same ingress gate and actual
`DirectCableAttempt`, TLS wires, JNI, and two mGBA owners. Explicit local
decisions produce three new native IRQs on the third socket. An injected
permission revision change between the guest's local action and its
owner callback denies its attach. The other owner may provisionally
attach but retires before either sees a new packet or frame; both
retain the five completed transfers and private SRAM. Peer final votes,
permission observations and UI inputs are fixtures here; no production
handoff or Android runtime/physical transport is verified.

### AOSP 35 Player lifecycle probe (separate, explicit lab)

The disposable SDK35 overlay now scopes the confirmation dialog to its
own recovery offer and dismisses it on revocation without dismissing a
future offer. The optional instrumenter uses the actual copied Player
Activity and its real dialog callbacks: local No, revocation of the app's
Wi-Fi Link opt-in, and AOSP Home via UiAutomation while a prompt is shown.
It invokes the saved positive control after opt-out and Home and asserts
that the channel stayed closed, no cable start or owner reservation
remains, and no send/poll occurred. All candidates/credentials in this
instrumenter are synthetic. Wi-Fi opt-in is an app-level decision, not
Android permission revocation; the instrumentation does not authorize a
positive recovery path or replace the native host tests.

Commands from the recovery-window directory:

```sh
export ANDROID_SDK35_DIR="$ANDROID_SDK_ROOT/platforms/android-35"
export ANDROID_SDK35_BUILD_TOOLS="$ANDROID_SDK_ROOT/build-tools/35.0.0"
# SDK35 compile only; no APK or native/adb required:
MAKER_RECOVERY_LIFECYCLE_QA=1 bash check-activity-sdk35.sh
# Prepare native x86_64 Player fixture libs via scripts/build-direct-native.sh
# and set MAKER_PLAYER_FIXTURE_LIBS to their parent, and GBA_LLVM to the NDK LLVM bin.
# Optional APK package + run, only against an unused isolated AOSP API35 AVD:
MAKER_RECOVERY_LIFECYCLE_QA=1 bash check-activity-sdk35.sh /absolute/private/link-lifecycle-lab.apk
bash run-activity-lifecycle-avd.sh emulator-5554 /absolute/private/link-lifecycle-lab.apk
```

The probe is never packaged in normal builds. The runner requires an
emulator API35, refuses an existing installation, and uninstalls only
its disposable package. The SDK35 compilation is local evidence;
packaging and Android execution still need the indicated AVD toolchain.

The separate `maker-link-recovery-lifecycle-aosp` branch is the only GitHub
Actions ref that may start this probe. Its workflow is read-only, uses
a pinned checkout with no persisted credential, and archives only the
exact tracked Player/harness sources. It refuses pre-existing keys,
cartridges, saves, libraries and APKs. It reuses the pinned SDK35/NDK,
CMake and mGBA fixture-build inputs, then signs one synthetic x86_64 APK
with one-run credentials in private temporary storage. The single AOSP
35 AVD must pass both the instrumentation marker and Android's success
code; the package and AVD are removed. No key, app, ROM, screenshot, log
archive, cache or release is uploaded by this workflow. Local
compile-only checks do not execute this workflow; the runtime evidence
must come from the exact branch run.

The AVD runner requests raw `am instrument -w -r` output and requires
exactly one structured final success marker and one final Android result
code of `-1`. AOSP's pretty mode can emit only the supplied stream,
even when the test finishes successfully, so its readable marker alone
does not qualify as a pass. The local mocked-ADB contract test covers
that truncated form, status-only, missing/duplicate marker, and
missing/duplicate/unsuccessful code before the workflow installs the SDK.

The owner-activation JVM probe also queues two explicit approvals against one
Activity, owner, and core generation: obsolete Wi-Fi and independently sealed
Bluetooth. It executes the obsolete completion both before and after the
replacement's owner callback. The obsolete endpoint alone closes; it can
neither clear the replacement reservation nor cancel the one replacement
begin. These are modeled callback orders, not Android scheduling, actual
Bluetooth I/O, permission revocation, or production recovery.

The disposable AOSP Player probe additionally parks the real owner Handler,
queues ordinary authenticated cable admission, scoped Wi-Fi stop and Bluetooth
replacement through the copied Activity, then releases the FIFO. It requires the
old channel to close without traffic, and the new owner to publish a native MODE
on a synthetic endpoint before normal teardown. The separate raw receipt is
`LINK_ACTIVITY_REPLACEMENT_FIFO_OK`. This exercises admission, not Bluetooth
pairing/radio, framework permission changes, or Player recovery in production.

The separate `LINK_ACTIVITY_ACTIVE_SCOPED_STOP_OK` receipt requires that a
second, late Wi-Fi stop after the replacement is already active survive an
owner-queue barrier and that the replacement still polls afterward. The
matching Bluetooth stop must instead release that cable exactly once. Both
endpoints are synthetic; this does not test Bluetooth radio or OS permission
revocation.

`LINK_ACTIVITY_ACTIVE_EOF_SOLO_OK` is an independent local fixture for loss
reported by an already active channel, with no stop requested by the UI. The
Android owner must retire it once, run new native solo frames, and admit a
fresh ordinary cable without replay or automatic reattachment. This injects
the channel loss signal: it does not test actual TCP EOF, Android radio or
permission loss, a peer mid-transfer, or recovery of a real session.

`LINK_ACTIVITY_EOF_LATE_INBOX_OK` extends active transport EOF coverage
without inferring a real radio callback. Once the fresh Wi-Fi fixture has
explicitly started, an otherwise-valid MODE packet with the same wire epoch
is staged in the simulated retired reader's inbox. The fresh endpoint must
continue through at least three poll and native-frame advances. The old packet
must remain unread, and the retired endpoint must not be polled, checked,
written, or closed again. This is an isolated Activity/JNI ownership test, not
a real Wi-Fi, Bluetooth, or USB transport test.

`LINK_ACTIVITY_HOME_FRESH_ADMISSION_OK` fences a fresh approval queued but
not committed when the user presses Home. The core owner is held until the
same actual Activity returns to the foreground. While that old admission
callback is still queued, a second synthetic approval reserves a new
Wi-Fi generation. After release, the old endpoint must close exactly once
without any liveness or IO call; the new endpoint is the only native start
and continues through at least three native frames. This is distinct from
closing a recovery invitation overlay on Home and from an active transport
loss. It uses no real Wi-Fi peer or radio and changes no production sources.

`LINK_ACTIVITY_STALE_LAN_CANCEL_OK` uses the real Activity's Wi-Fi panel
and actual Android button callbacks, with no sockets or radio. The disposable
overlay factors the stock "Preparando Link local" dialog around a synthetic
pending attempt. It invokes the retired dialog's real Cancel button after a
fresh dialog/attempt exists: the original unscoped listener is the negative
control (cancels the fresh attempt), while the exact-dialog-and-attempt guard
must leave the replacement intact. The replacement's own Cancel must still
work. The experiment does not change shipping Player or claim to exercise
stale callbacks in other dialogs, active cable traffic, or hardware.
