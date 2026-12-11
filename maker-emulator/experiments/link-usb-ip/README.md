# USB IP route policy, host experiment only

No production transport, USB discovery or socket changes. The pure test
explores selecting an explicitly chosen Android Network advertising only
`TRANSPORT_USB` (API 31+). Both endpoints must have distinct RFC 1918 IPv4
addresses on that specific link. It refuses ambiguous sources, Wi-Fi/
Ethernet/VPN fallback, nonprivate or broadcast peers, and a route that
changes handle, interface, address or prefix. IPv6 and self-assigned
link-local are intentionally not admitted by this prototype.

The eventual Android adapter must use the selected `Network`'s socket
factory on the guest and bind the host to the verified selected address,
revalidate during use (including network lost), and retain the existing
certificate pin, invitation token and approval. The pure policy cannot
prove that Android reported a link, that either phone negotiated USB
roles, or that an actual socket went through a cable.

Different lab routes:
- Standard Android Virtual Device does not provide generic virtual USB
  hardware. Recent [Emulator releases](https://developer.android.com/studio/releases/emulator)
  describe passthrough of a **physical** USB device on Windows; that is
  not evidence of two virtual Android devices connected by a USB cable.
  See [advanced Emulator usage](https://developer.android.com/studio/run/advanced-emulator-usage).
- [Android CTS Verifier](https://source.android.com/docs/compatibility/cts/verifier)
  tests Accessory mode with a Linux hardware host. That is not an
  Android↔Android cable or an IP-over-USB test.
- [USB Host and Accessory](https://developer.android.com/develop/connectivity/usb)
  have different permissions and data paths from an existing
  [IP network reporting TRANSPORT_USB](https://developer.android.com/reference/android/net/NetworkCapabilities#TRANSPORT_USB).
  ADB forwarding or generic virtual Ethernet is not USB acceptance.

Run `bash check.sh` for policy controls. The next gate is to observe a
real OS-selected USB network, prove source/route on both ends and exercise
disconnect; keep the product path disabled without that evidence.

`UsbIpLease` models serialized callback delivery for an explicitly selected
handle/generation. A bare availability signal or early link properties
cannot open a session. Later callbacks must attest an exclusive USB
transport followed by a valid source/peer route for that same generation.
Loss, reclassification, or changed selected link properties retires an
admitted USB owner once; the retired lease cannot rearm. The harness keeps
an independent Wi-Fi sentinel and checks it survives all these events,
including a Wi-Fi callback with the exact same subnet.

This does not instantiate Android ConnectivityManager, bind a real socket,
authenticate a peer, inspect actual routing, or observe any emulated or
physical USB network. Keep the Player's USB transport disabled. When an
eligible Android environment is available, first observe its actual
NetworkCapabilities/LinkProperties without a socket; only then proceed
with a separate Android adapter and authentication evidence.
