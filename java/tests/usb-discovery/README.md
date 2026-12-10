# Offline USB discovery contract

Run `java/check-usb-discovery.sh`. The real `UsbIpLink.discover` runs on the JVM
against fixture-only Android signatures. The fixture does not open sockets,
use radios, make DNS lookups, start tethering or certify a physical Android
pair. It intentionally cannot model whether a device/OEM publishes a network:
the empty snapshot only asserts the returned status for absence of visibility.

- [SDK transport constants](https://developer.android.com/reference/android/net/NetworkCapabilities):
  USB is transport 8 (API 31), not Ethernet (3). Thread is API 34 and
  Satellite is API 35 in the base SDK. The fixture checks the app's base SDK
  guards, not the behavior of extension releases or modems.
- [Android 15 local-network capability](https://developer.android.com/reference/android/net/NetworkCapabilities#NET_CAPABILITY_LOCAL_NETWORK)
  includes USB tethering as an example of the IP-advertising side. Target
  SDKs below 35 require an explicit network request with this capability
  to see networks carrying it. This fixture supplies already-visible
  snapshots and does not simulate framework permission or request semantics.
- [AOSP EthernetTracker](https://android.googlesource.com/platform/packages/modules/Connectivity/+/refs/heads/main/service-t/src/com/android/server/ethernet/EthernetTracker.java#83)
  documents USB adapters and defaults to Ethernet capabilities for tracked
  networks. Its default name regex includes usbN at V/API 35 as well as ethN,
  but includes only ethN on T/U; product configuration can override it. Thus
  usb0 with only Ethernet is rejected, and eth9 with only USB can be eligible.
  Names and the physical bus are not evidence of a selectable USB transport.

Other rows include permission denial before and during enumeration, stale
capabilities, null properties, an unspecified address, multiple addresses on
one selected network, unchanged lack of fallback, and mixed transports (VPN,
Ethernet, cellular, Wi-Fi, Bluetooth, Wi-Fi Aware, Thread and Satellite).
