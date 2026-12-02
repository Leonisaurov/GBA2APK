# Two-AVD production LAN protocol smoke

On the backup branch only, dispatch **Android two-AVD Wi-Fi Link
(opt-in)** or include `[run-android-link]` in the pushed head commit
message. The separate stable Android smoke is not modified.

The runner uses two freshly created API 34 x86_64 AVDs, boots them
sequentially with KVM, and keeps separately located writable userdata.
Both read one installed OS image. It requires Android Emulator
36.5.0 or newer and distinct `wlan0` IPv4 addresses. There is no port
redirection, relay or manual endpoint fallback. The guest is given
only the advertised DNS-SD name, and must discover/resolve that
exact offer to the host's real guest IP. The host checks the peer
is on its selected Wi-Fi and receives a separate consent command
after the connection becomes pending. Both Android processes
must acknowledge the same two distinct 16-bit words through the
production framed multiplayer session. A port uses TCP inside the
shared virtual Wi-Fi network, not a host-forwarded tunnel.

The APK is a synthetic verifier, not a game or a copy of the
production UI. It uses the production DNS-SD, selected Network
dial, framing, mailbox and multiplayer serial/session classes.
No ROM or save data is used. Logs report version, stock VM boot,
disk, Wi-Fi addresses and protocol outcomes; they do not include
ROMs or screenshots. This scope does not establish physical
phone behavior, Bluetooth, USB, or real-game Link Cable behavior.

Sources: [Android Emulator interconnection](https://developer.android.com/studio/run/emulator-networking-interconnect)
and [GitHub-hosted runners](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).
