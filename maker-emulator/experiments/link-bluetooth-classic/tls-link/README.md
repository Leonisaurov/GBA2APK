# Secure RFCOMM → typed GBA Link transport: independent host holdout

[Run 48654849736](https://github.com/Leonisaurov/GBA2APK/actions/runs/48654849736)
on exact commit `7290df8` established secure Android Classic RFCOMM between
two AOSP 35 AVDs: named pair, actual secure listen/accept/connect, reciprocal
synthetic nonce validation, Wi-Fi and cellular data off. That experiment
does not use JSSE, AndroidKeyStore, mGBA, or a user game.

This intentionally separate holdout sends actual production v1 serial
OFFER/ANSWER **codec** events after the existing experimental stream TLS
invitation + explicit approval. Run `bash check.sh` with JDK 17+. It uses
fragmented memory pipes, ephemeral software P-256 keys, TLS 1.2 and 1.3.
Both versions round-trip correct words and reject a stale round after TLS.
Both prove wrong certificate pin and wrong token never reach approval;
explicit denial and pre-approval serial output also fail closed. It uses the
production codec, not its TCP queues, and no emulation or physical radio.

Next independent Android rung: use the approved lab's already-bonded secure
RFCOMM sockets as the stream carrier; create a fresh AndroidKeyStore EC key
on the host and export only its public certificate SHA-256 pin. Provision
the expected pin and ephemeral one-use token to the exact disposable peer
through the lab's out-of-band test control plane (never infer trust from the
bond or transport-supplied pin). Require explicit host approval after pin/
token verification, run this typed transcript in both directions, and stop
before wiring any actual emulator owner. Compare to an independent Android
provider/AndroidKeyStore pipe control and negative wrong pin/token cases to
localize failures. A fresh authenticated lease is needed after disconnect;
no state/ROUND replay to hide uncertainty. No wire change, public Player
feature, game tests or Bluetooth controller claim follows from this holdout.

## Manual Android entry point (prepared; not executed here)

Build the same disposable ClassicLab APK (API 35) with `../build.sh` from
this directory. Follow the parent README for two fresh visible API 35 AVDs
in one netsim scene, stock Nearby Devices/grant, discovery and mutual bond.
Keep Wi-Fi and data off. On the host tap **Anfitrión: prueba TLS por
Bluetooth**. The disposable host creates one fresh AndroidKeyStore identity
and shows a single-use code with its public pin and token in a protected
dialog. Type the exact code into **Invitado: ingresar invitación TLS** on
the expected guest via the operator's independent channel. Do not collect
screenshots, UI dumps, clipboard entries or ADB trace logs of the code.
After the guest's TLS and token checks, visibly select **Autorizar** in
the host consent dialog. Require *both* `RFCOMM_TLS_OK_HOST` and
`RFCOMM_TLS_OK_GUEST` (only fixed markers; no credentials). Also run fresh
sessions with modified pin, modified token, and visible **Rechazar**.
For the first two no host approval should appear; rejection must not show
serial proof. For each attempt use the newly displayed code, never reuse
one. Existing tier 3 CI doesn't invoke these controls. No physical radio,
controller, native core, commercial game or public app is exercised.

## Opt-in hosted Android tier

Dispatch the manual Bluetooth Classic workflow with `tls_serial=true`
on the lab branch. Other defaults are unchanged. This tier creates a
separately signed **debuggable diagnostic APK** only inside the disposable
two-AVD job, so its short-lived invitation can be passed via ADB stdin
between private app sandboxes. It is not stored as a runner file, sent
through Bluetooth as the source of trust, printed, or uploaded. The AVD
handoff files are consumed/unlinked before use; job cleanup removes
disposable AVD images even on failure. Never release the lab APK.

First explicitly reject a fresh pinned session through the app dialog, then
accept a different fresh session. A pass requires the actual typed serial
transcript on **both** sides and neither success marker after rejection.
This tier still does not run guest cores, the public game Player, or real
Bluetooth hardware.

## Host asynchronous Player-channel candidate

`ClassicAsyncChannel` implements the generated Player's nonblocking
`DirectLinkOwner.Channel` interface in the experiment only. After pin,
token and consent, it assigns exactly one TLS wrap and one unwrap
worker. Transport-side reads/writes may block; owner calls never wait on
I/O. Each direction has a 16-packet queue. Overflow, malformed frames,
transport EOF and unexpected post-admission handshake close the channel
and purge pending frames; no retry or session reuse is inferred.
`check.sh` tests 100 simultaneous bilateral rounds per TLS version on
fragmented loopback, guest MODE before host sends, incoming delivery
while the same peer's TLS writer is blocked, both queue saturation
paths, remote close and refusal to construct a channel when consent is
missing. Loopback timings are not estimates for Bluetooth radio.
No generated APK, Android TLS provider/worker combination or native
two-core Bluetooth game is exercised by these new tests. The existing
Wi-Fi implementation is unchanged.

On the follow-up async lab, opt-in `tls_serial=true` invokes
`ClassicAsyncTranscript` on both actual RFCOMM sockets after authenticated
consent. The host must receive a guest MODE before sending any application
frame. Both peers then enqueue every own frame before reading the other's,
verify 100 OFFER/ANSWER rounds and exchange a final stop MODE. CI requires
both async-specific markers and per-peer elapsed microseconds; plain scripted
RFCOMM or a manual synchronous acceptance cannot satisfy these gates.
The explicit rejection run remains first. The exact Android transcript is
also exercised over fragmented host loopback with both TLS versions.

## Native cable holdout (opt-in, host only)

Set `MAKER_CLASSIC_ASYNC_NATIVE=1` when running
`maker-emulator/player/native/tests/check-direct-link-jni.sh` with the
normal pinned mGBA host library, JNI headers and ARM LLVM settings. The
same test suite also runs the unchanged production Wi‑Fi/TLS control.
The added case substitutes the asynchronous Classic channel under two
real, independently paced `DirectLinkOwner` instances and their JNI
mGBA cores. It uses two separately assembled synthetic cartridge roles
and fragmented loopback byte streams. For TLS 1.2 and 1.3 it checks two
cable epochs, exact guest counts and private save bytes, plus a mid-answer
cut: virtual clocks remain parked pending the answer, no reply is invented,
and solo frames/local state become available again. This is a native
cable execution test with the same Classic channel, not a Bluetooth
radio or Android Player test; the Android lab above is separate evidence.

## Instrumented Android Player gate (opt-in)

The same manual workflow also offers `native_player=true`. It builds an
isolated API 35 ClassicLab APK with the exact DirectLinkOwner, the Maker's
JNI bridge and pinned mGBA, and two freshly assembled synthetic cartridge
roles. The APK and its one-day disposable signing identity are not
published. No ROM is accepted from outside this test. Stock pair and
in-app Link approval remain required; explicitly rejecting must not start
either native core. Once a fresh invitation is accepted, both independently
paced owners must complete eight real serial transactions over two cable
epochs on secure RFCOMM and pinned TLS, report native-specific acceptance
and per-peer elapsed time, and permit a solo frame and save again. The
fixture also checks its distinct local SRAM bytes. The default message-only
tier and the public Player remain unchanged. This gate does not test
retail games, real Bluetooth radios, or the public Player Activity/menu.
