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
