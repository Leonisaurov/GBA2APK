# GBA2APK Maker: host proof of the Netpacket 78 seam

Build the exact source of [Aelvryx mGBA Wi-Fi Link 0.2.0](https://github.com/Aelvryx/mgba-wifi-link/tree/86cc1c26eaf26b5024689c5cb723aa6152efb795) with CMake: BUILD_QT=OFF, BUILD_SDL=OFF, BUILD_LIBRETRO=ON, target mgba_libretro. Then keep the build and source in external directories and run:

    bash check.sh /pinned/source /host/build

The Linux harness executes two fresh libretro frontend processes through either a private connected Unix seqpacket pair or length-framed bidirectional TCP (listening only on loopback/ephemeral port during setup). This is not an Android app, a Wi-Fi-device test, or a protocol-compatible RetroArch client. No external service is contacted. The output may include the core reporting transport stopped during intentional teardown. Pass uses actual verified Multi-Pak fixture transfers, no fixture errors/timeouts, the public libretro serialization lock, distinct marker survival in the two local save backing buffers, and video/packet activity as separate evidence. The fixture does not write SRAM. The mismatch control appends one inert byte on one endpoint and checks that the exact ROM admission refusal happens on both with unchanged local markers.

The JDK 8-targeted stream adapter and test are in `java/` (use JDK 11+; set `JAVAC`/`JAVA` when needed). A packet is a four-byte network-order length 1–65,536 followed by exactly that many bytes. The adapter queues no more than 32 incoming and 32 outgoing packets, copies native-owned packets before enqueue, and terminates rather than dropping reliable traffic on overload. Read/write driver work stays off the emulation thread. Tests cover real loopback TCP send/receive, split and adjacent frames, malformed/oversized lengths, truncation, EOF, buffer custody and stalled writes. The C harness fails if a nonblocking send is partial; the prospective Java transport uses a dedicated writer instead. The harness also runs two real mGBA cores through a Java relay using the same adapter on both directions, with a matching-ROM positive and a one-byte mismatch control.

**Transport/security boundary:** loopback-only tests deliberately have no authentication or encryption. `LinkPacketStream` accepts an already authorized private stream; it does not authorize one. A real LAN app may use authenticated encryption, such as TLS with expected ephemeral peer identity verified through an out-of-band invitation, and explicit approval at both ends before the native session emits data. Do not rely on discovery or ROM equality for authorization. Link's fork may exchange cartridge save state; tell both players before pairing and independently validate all untrusted peer payloads before handing them to native. No production Player opens a Link listener merely because this experiment exists.

## Android migration boundary

- The delivered Maker Player uses direct JNI with mGBA's standalone `mCore` API, not the libretro frontend. A .so swap is not sufficient. Add a new pinned libretro runner in JNI supplying env, video, PCM, input, and load/unload callbacks. Reuse one Java UI and keep one core session, one emulation thread, and existing GBA button mapping. The fork runs the secondary replica internally.
- Capture command 78 from the core at load. Validate protocol_version in the app-level host/join admission. Host calls start(0, send, receivePoll) before connected(1); client invokes start(1, ...) after admission. Perform poll, receive, stop, and all emulation calls on the owning emulation thread. receivePoll must drain queued packets even while a frame is waiting; it must not block on the Android UI or network producer.
- On Java/UI side, opt into LAN hosting or explicitly consent to a found peer; use NSD or an IP-entry fallback for discovery only. A separate network thread can provide bounded reliable, ordered messages (for example framed TCP, not raw TCP chunks), no larger than 64 KiB, and surface connection loss. Admit only one peer, verify ROM eligibility and get consent that local cartridge save state is sent directly to the peer while pairing. Never upload ROMs or saves to a server. On backpressure or interruption, schedule one orderly stop, don't silently drop reliable messages.
- Route battery data through the local role's RETRO_MEMORY_SAVE_RAM, not the shadow core. Isolate files by ROM hash and export/import battery save before migrating an existing .sav. Do not store temporary paired snapshots on disk. While connected, disable save-state manipulation, cheats, rewind, fast-forward and perform orderly disconnect before backgrounding.
- First two-Android gate: the included CC0 workload on ordinary LAN; then same revision FireRed x2 with different local saves and a validated Cable Club trade persisted across both restarts. No RFU/Union Room, arbitrary cross-ROM titles, Bluetooth-transport or USB-direct claim follows. A paired Bluetooth Classic stream and USB network interface can reuse framing, but direct USB between stock Android phones needs a compatible host/accessory role and a receiver/API capable of claiming that interface; USB tethering/USB-IP is not direct cable support. Typical Bluetooth controllers are unrelated to transport.

## Re-pairing control

The harness opens two independent TCP streams for two Link rounds in the same
process pair. `--tcp --reconnect-reset` explicitly resets both guest CPUs before
the second pairing and requires working serial exchanges and the original local
battery markers in both rounds. This is not evidence that a game can reconnect
at an arbitrary PC. As a manual negative diagnostic, run the frontend with
`--tcp --reconnect` (no reset): the continuous fixture can go permanently into
SIO error after its active link is cut. The second session reaching ready and
locking serialization is insufficient to say the guest resumed. This fixture
does not implement exiting and re-entering a multiplayer menu; validating that
needs a rearmable fixture or a real game's Cable Club route. Never silently
reset while pairing on a player's behalf.

## Android transport API notes

- [Network service discovery](https://developer.android.com/reference/android/net/nsd/NsdManager.html) for opt-in host announcement and guest listing; advertise the Maker service version only, not ROM name/hash or the save. Discovery is not a cryptographic identity. Keep manual LAN address entry on networks that block mDNS. Review [local network permission](https://developer.android.com/privacy-and-security/local-network-permission) when changing target SDK.
- [Secure Bluetooth Classic RFCOMM](https://developer.android.com/develop/connectivity/bluetooth/connect-bluetooth-devices) for a chosen paired phone, not headsets/controllers. Android 12+ needs user-granted `BLUETOOTH_CONNECT` for communication; add scan/discoverability only for a separate feature. Close the listening socket after one authorized peer.
- [Android USB host/accessory overview](https://developer.android.com/develop/connectivity/usb) distinguishes roles and device support. A generic USB-C cable by itself does not create a reliable app-to-app stream with stock phones. Any USB-network path is still IP, labeled accordingly.

## Privacy gate (replicated upstream)

Do not wire this protocol to production games by default. Each endpoint sends
the authenticated peer its current logical machine state (`0x61000` bytes,
including CPU/registers and live memories) plus the entire active cartridge
save (up to `0x20000` bytes), along with role/frame/RTC metadata. This is a
replica data transfer, not just a virtual cable. Copies for the remote role
remain in RAM in the unmodified fork, but the peer device can read and retain
them. Encryption protects transit, not from the chosen peer. No original ROM
file is sent in the v2 replica envelopes, but the content identity is sent
and volatile memory can contain data copied out of the ROM. Advertise neither
in discovery. See the pinned fork's
[`GBAReplicaCapture`](https://github.com/Aelvryx/mgba-wifi-link/blob/86cc1c26eaf26b5024689c5cb723aa6152efb795/src/gba/replica.c#L331)
and
[`_sendLocalReplica`](https://github.com/Aelvryx/mgba-wifi-link/blob/86cc1c26eaf26b5024689c5cb723aa6152efb795/src/gba/sio/netplay/session-v2.c#L611).

`bash check-disclosure.sh /pinned/source /host/build` creates an isolated
SRAM-active variant of the pinned CC0 ROM, then fills both synthetic cartridges'
32-KiB saves from two different deterministic patterns. The Java relay
reassembles and, if needed, decompresses the actual network packets in RAM.
It verifies every SRAM byte in each direction and a synthetic live EWRAM
marker. The one-byte ROM mismatch control verifies that HELLO was exchanged
but that neither side emitted a replica. It never saves, prints or accepts a
regular user cartridge or private save.

If a future isolated experimental replicated mode is offered at all, require
separate named-peer approval **on both sides before** `net.start`, in plain
language about both save and live memory. Use a bounded session-specific
authenticated channel, separate explicitly chosen disposable saves (not an
automatic copy of the normal save), no shadow files, no remote payload logs,
and no automatic launch after discovery. Do not promise “private against the
peer” for that mode. For normal Maker Link, see the no-snapshot
[serial-only prototype](../link-serial-only/README.md).
