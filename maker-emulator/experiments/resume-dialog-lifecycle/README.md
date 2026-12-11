# Maker / Player resume-dialog lifecycle control

This is a standalone **synthetic** check with a host path and an optional
Android UI path. It needs no sibling checkout, personal assets, production
trust, game data, real transport, stored signing key, or Android
instrumentation runtime.
The only endpoint inputs are invented integer checkpoint IDs and fake
closeable results.

Set `JAVA_HOME` and `ANDROID_HOME` (SDK platform 35), then run `bash check.sh`. The host step compiles Java 8 and drives the Maker
dialog adapter using tiny in-memory Android UI API stubs. The real
`AlertDialog` builder calls are then separately compiled against the
installed Android SDK to catch platform signature mismatches. That second
step is compile-only.

The actual presentation calls check dialog identity as well as generation:
a callback from the old prompt cannot take ownership of a new dialog, even
when the offer and waiting screen use the same ticket. The extracted
`PlayerResumeFlow` coordinates main/UI work, core callbacks and transport
callbacks independently. The holder identity and explicit local choice gate
the transfer. Cancel, pause, owner replacement, destruction, queue rejection
and timeout dispose of any unadopted proof; only the captured live core lane
may adopt. A refusal may notify the synthetic peer but can never adopt,
even if that fake peer supplies a valid-looking result. The no-reserve
screen is also tested as a presentation-only pause.

For a downstream integration, wire this seam to the Activity's actual
main-thread handler, core handler and I/O worker. Use one endpoint per
paused owner, pass its bounded deadline, call `expire()` from the existing
owner timer, invalidate synchronously on pause/destroy, and implement
`prepare`/`adopt` as bounded **core-thread** operations. Only a successful
`adopt` transfers ownership of the proof; a negative or throwing adoption
must not consume it. The attempt's cancellation must be safe on any
calling thread and must unblock I/O. Destroying an already adopted owner
and its proof remains the owning Activity's responsibility.

This seam and its test are separable and **not yet wired into the shipping
Maker Activity**. A pass does not validate Android rendering, Bluetooth,
Wi-Fi, an in-game menu or a cooperative game. No CI job was launched.

## Optional AVD runner

This detached experiment sits on Maker 0.1.31. The ordinary Maker and Player
source/build/release files are unchanged. The framework-backed test app is
an isolated package, with no permissions, native library, game assets, or
release key. `build-android.sh` compiles only this app and creates its
ephemeral signing key outside the source tree.

The existing manual **Maker Bluetooth Classic topology (manual, no artifacts)**
workflow keeps its default-branch input contract (no inputs). The opt-in is
the exact ref `lab-maker-031-resume-dialog-avd`: on that ref the normal
`topology` job is skipped and only `resume-dialog` runs. On main and other
branches the preflight keeps its prior behavior, with no synthetic job.
After separate authorization to push and dispatch, select the exact branch
in GitHub's **Run workflow** selector, or use:

```sh
gh workflow run maker-bluetooth-classic-preflight.yml \
  --repo Leonisaurov/GBA2APK --ref lab-maker-031-resume-dialog-avd
```

Do not dispatch against main for this test. This uses one clean AOSP API 35
device and no upload/publish step. The Python harness reads the accessibility
hierarchy and taps real framework buttons. It does not invoke callbacks
programmatically via instrumentation. It checks Retomar, Rechazar, Cancelar,
mismatch, Home/reopen and exit when unavailable, then compares visible
synthetic adoption/cancellation/release counters. The endpoints are made-up
in-memory objects. The delayed result is intentionally delivered even
after fake cancellation to test the lifecycle barrier.

The host driver can be checked independently with
`python3 tap-android.py --self-test`. A device run is not part of the host
proof. This is not evidence for a cartridge, the normal Player Activity,
actual transport, or a multiplayer battle. No CI job was dispatched.
