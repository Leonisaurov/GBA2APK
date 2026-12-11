# One opt-in generated Player Bluetooth journey

Not executed on Android in this candidate. This branch does not publish
Maker, request nearby-device permissions in normal packages, enable the
Bluetooth menu by default, or alter Wi-Fi. The builder adds the Bluetooth
permission and menu metadata only to a locally signed `-lab` template. It
materializes two distinct Player apps with Maker's APK packer/signer and
freshly assembled synthetic role cartridges. No user or retail asset.

## Prepare
1. With API35 build-tools, the Maker's exact Player JNI libraries, and ARM
   LLVM, run `build-classic-player-candidate.sh /new/absolute/out`.
2. Reuse the Bluetooth Classic lab's disposable pair of Android 35 AVDs in
   one netsim scene, with no Wi-Fi or mobile data. Pair through Android's
   stock dialogs using the known Classic diagnostic from the lab branch.
   Do not delete the pairing when switching from the diagnostic APK.
3. Install role0 on the host and role1 on the guest and use each generated
   `component.txt` to start its Player. Do not run the native fixture APK
   for this journey; Player must visibly open the blue **A** game screen.

## Test through the generated Player
1. In each game open the options icon, then **Bluetooth** (not the existing
   Wi-Fi **Link** tile); continue and allow the stock Nearby Devices dialog.
   If Android restarts the Activity after permission, reopen the options.
2. Host: **Anfitrión: crear invitación** and choose the expected bonded
   device. Guest: **Invitado: usar invitación**, choose the bonded host,
   and enter the short-lived code out of band. Do not dump windows,
   screenshot, publish or log during code display/input. Do not change any
   system security setting. Verify **Rechazar** sends neither app into a
   cable session (the games remain blue and the panel must not show
   “Cable conectado”); use a fresh invitation afterwards.
3. Repeat selection with the new code, tap **Autorizar** on the host.
   In both games press and release the Player's on-screen A in the blue
   gate; both should progress to yellow A. Press/release A separately
   on both again. Both must reach stable full green. Red, no yellow gate,
   or green on only one role fails. Green in the synthetic ROM means
   four hardware baud settings in each of two cable epochs, all eight
   port words and the distinct local SRAM sentinel checked.
4. Use **Bluetooth → Desconectar**. Verify both return to solo options
   and that **Guardar rápido** is available again. Do not label this
   manual checklist as passed without evidence from both generated apps.

This result would cover generated Player UX + native serial in two AVDs,
not a commercial game, Android hardware Bluetooth, or a Maker release.
The previously verified instrumented APK and host tests are independent.

## Reproducible disposable CI gate

On the isolated candidate branch, dispatch
`maker-bluetooth-classic-preflight.yml -f generated_player=true` once.
The same workflow's existing stock permission/discovery/bond steps
prepare the two AVDs, with Wi-Fi and mobile data disabled. It then installs
two freshly generated, separately signed lab APKs at the exact Player
entry point. The gate uses the real options/Bluetooth tile, role chooser,
paired-device row, Android Nearby Devices prompt, guest Connect, and host
Rechazar/Autorizar controls. It requires rejection with no accepted-channel
marker, then uses a fresh invitation; it checks both games' real blue,
amber, and green screen signatures and quick-save affordance after
disconnect. It is not run until a maintainer dispatches the opt-in.

Only this workflow's disposable debug fixtures permit private run-as
transfer of the invitation. The Player checks both the special metadata
and exact SHA-256 of one of the two synthetic role ROMs before this handoff
is available. The code is never put on screen, in the command line or logs
by this variant, and is removed on both sides as it is consumed. This test
plumbing neither approves the connection nor starts either game for the
operator. It does not change the public Player manifest or make a release.

The workflow also attests the exact cable owner accepting the transport
before sending input. The three game phases are checked against fixed
pixels in the bitmap actually submitted to the Player Canvas, not
against a shell screenshot that can include transient overlays. These
markers are compiled out by the runtime fixture gate for ordinary games:
they require the disposable debug manifest and one of the two exact role
digests. The runner still measures the Android viewport and taps the
actual touch control; it never synthesizes a game state.

## Non-debug clipboard and stable-signing candidate

`check-classic-player-stable-signing.sh` builds versions 201 and 202 with
one dedicated QA certificate. It compares each role's package and signer
digest, checks the monotonically increasing versionCode and requires
the regular Bluetooth menu opt-in but rejects debug and automation
manifest flags. This is a signature/update-identity comparison, not an
Android in-place update result or a production signature. Never use a
production release key in the lab.

Repeat the journey on the same disposable AVD topology with **both
non-debug** generated APKs (do not set `MAKER_BT_GENERATED_CI`):
1. Pair through Android. Open the host invitation as usual, tap **Copiar
   código**. Move the copy out of band, and return the host to the
   foreground **before** connecting the guest. The pending invitation
   survives a brief app switch only if copied deliberately and only until
   the existing invitation deadline; a live cable still closes on pause.
2. Paste on the guest using **Pegar código**, tap **Conectar**, and
   verify a real, separately displayed host decision. Confirm reject,
   then repeat with a fresh code and accept. Neither workflow should
   re-use an earlier invitation. On either outcome the Player-owned
   clipboard copy is cleared once foreground if still unchanged; another
   app's replacement clipboard is not erased. Guest text is cleared in
   the editor at use or dismissal. The guest does not delete a clip it
   did not create.
3. Repeat with Cancel on the host, with expiry, and with an unrelated
   replacement text in the clipboard. Verify the Player-owned copy is
   absent in the first two; expect the replacement preserved in the
   last. Test radio reconnection separately; no background approvals.
4. Verify actual install/update on the same emulated role retaining
   its user data. Finish the synthetic blue/amber/green journey again.

A standalone no-permission `classic-clipboard-relay` test peer may
represent out-of-band messaging without changing either Player. It
reads the operating system's sensitive host clipboard after the real
button, transfers bytes through its own disposable sandbox (not through
either Player's sandbox) and populates the guest OS clipboard. It
only exposes fixed status labels. Use explicit foreground button actions;
never print captured code, place it in an argument, dump a window showing
the invitation, or include it in a screenshot. This helper is not a
precondition for product sharing or part of any Player.

Status: local SDK builds and certificate comparison cover the non-debug
package. Clipboard ownership logic is host-tested. Clipboard copy/paste,
platform cleanup and signed update delivery on AVDs remain unverified.

### One non-debug Android CI gate

Dispatch the Bluetooth Classic workflow with only `clipboard_player=true`
on this lab branch. The gate builds revisions 201 and 202 using the same
throwaway QA signing key, rejects debug/handoff flags in each actual
Player manifest, and pairs one disposable AVD pair through Android's UI.
A separately signed, permission-free relay is the only app using private
ADB app storage to model out-of-band delivery; neither Player uses
`run-as` or a fixture handoff. A relay instrumentation action clicks
exact visible buttons through accessibility without exporting secure
invitation windows. Runner logs include fixed action/stage labels only.

The gate checks an unrelated clipboard entry survives cancel, then a
normal clipboard-pasted invitation reaches the visible host reject
button and the Player-owned copy is removed. A fresh normal invite
must reach the visible accept button and both synthetic games must
advance through both cable epochs. After disconnect, both Players
quick-save the final scene and disable automatic resume. The Android
package manager must accept `install -r` of the same-signed update;
each updated Player must preserve the setting (starts blue) and
manually restore its pre-update save to green. No release key is used.

If emulator Android blocks clipboard focus or the protected-dialog
accessibility action, report the failing phase; do not fall back to
injecting an invite into the Player, overriding the OS or calling an
application method directly. The opt-in workflow is not yet executed.

### Short independent update gate

If the two-AVD Bluetooth, clipboard and cleanup milestones are already
verified, dispatch `maker-bluetooth-classic-preflight.yml -f solo_upgrade=true` once
instead of rerunning them. This uses a single clean Android 35 emulator
and an authored solo cartridge with the same visible blue/green
witnesses, no Bluetooth pairing, no auxiliary APK, no Player storage
access and no test instrumentation. An actual on-screen A gesture causes
blue→green. The real save button must save green, and the real resume
toggle is set off. Android installs non-debug versionCode 202 over
versionCode 201 with the exact same package and disposable QA signer.
The new process must initially draw blue (resume off) and the actual
quick-load button must restore the pre-update green save. This isolates
the packaging/retention question from the separately proven Bluetooth
menu/clipboard transport; it does not certify public signing or release.
