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
