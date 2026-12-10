# Android transport plan for cable-style GBA Link

The wire transports below eventually carry the serial-only driver messages.
They do not implement Nintendo's wireless adapter or a way to connect to a
physical GBA. Host tests do not prove an Android transport and do not justify
using the replica protocol: this flow must not transmit a cartridge file,
battery save, snapshot, running memory, or the user's full Game History.

| Stage | Design | Gate before enabling |
|---|---|---|
| Same Wi-Fi or other local IP network | Foreground only, opt-in **Estoy disponible**, Android [NSD](https://developer.android.com/develop/connectivity/wifi/use-nsd) advertises `_gba2apk._tcp.`. **Buscar** lists compatible peers. Fallback: user enters an IP/port; no subnet scan. | Test advertisement lifecycle, two apps, disappearing/stale or repeated records, port changes, network loss, refusal by either peer and reconnection from the guest. No persistent listener or multicast when the menu/session closes. |
| Bluetooth | First try device selection from Android-paired Classic devices and a secure RFCOMM socket with a project UUID. Link needs Bluetooth connection permissions on supported API levels; standard USB/Bluetooth HID controllers already exposed by Android's input system are separate. | Test reject/deny/revoke, adapter off, old pairing, wrong app UUID, dropped socket and opt-in reconnection. Do not start a scan merely to list already-paired devices. |
| USB | A phone seeing a USB port is not proof of peer communication. If Android exposes a user-enabled IP network carried over USB, run the same authenticated IP transport on that selected network. Direct generic USB-C between two phones remains unproven; ordinary Android USB host/device role negotiation alone does not promise a peer endpoint. | Verify the route actually uses the USB network, explicit fallback behavior, loss/role changes and no claim of cable support for unsupported devices. ADB forwarding is a lab tool, not a shipping transport. |

## Pairing and lifecycle

- NSD TXT offers protocol version only (plus the user-chosen temporary display
  alias in the advertisement name). Do not broadcast ROM hashes, title, saved
  application metadata, peer identity history or a pairing secret.
- Require visible consent on both ends. Authenticate the encrypted channel
  against an out-of-band fingerprint confirmation or a standard pairing method;
  don't trust a public LAN advertisement, a guessed name, or a bare short code.
- Keep Link clocks at the supported common rate, with no speed changes, cheats,
  or restore/rewind during a session. Enqueue bounded messages; never read/write a
  socket inside a native GBA callback or block Android's main thread. On hangup,
  restore a well-defined neutral serial state, discard stale session data and
  require a new pairing/session. Do not send private emulator state to resync.
- On Android releases using Wi-Fi multicast, follow [NSD multicast rules](https://developer.android.com/reference/android/net/nsd/NsdManager.html).
  Android target API 37+ requires [local-network access handling](https://developer.android.com/privacy-and-security/local-network-permission);
  evaluate system NSD picker for selecting one peer rather than requesting broad
  permission solely for a list. Maker currently targets below that threshold.
- Consult Android's [Bluetooth permissions](https://developer.android.com/develop/connectivity/bluetooth/bt-permissions)
  and [USB roles](https://developer.android.com/develop/connectivity/usb)
  and test platform-specific behavior separately from serial correctness.
