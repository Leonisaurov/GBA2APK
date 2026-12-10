# Interrupted ordinary cartridge-save writes

Run `bash java/check-detached-save-media.sh` with a JDK. The fixtures do not
include a real game or cartridge disk image. A writer JVM exports valid SRAM,
Flash64 and Flash128 saves with distinctive data. A separate reader JVM places
a truncated successor beside each committed file and deliberately feeds both
streams to the real Game loader. The short stream is rejected without changing
any byte of an already loaded save or a clean runtime. The valid prior stream
still loads byte for byte and is checked through the media's MMIO.

This is **format/guest-state validation**, not a reimplementation or test of
Android file replacement. MainActivity uses Android's `AtomicFile` for the
SHA-named normal save and reads only the stream selected by that platform API.
It does not enumerate alternatives after a malformed stream. In the
[AOSP `AtomicFile.openRead()` implementation for the new-file scheme](https://android.googlesource.com/platform/frameworks/base/+/refs/tags/android-cts-12.0_r3/core/java/android/util/AtomicFile.java),
an existing base wins over an incomplete `.new` and a legacy `.bak` is
restored before reading. Older supported releases use the
[legacy backup scheme](https://android.googlesource.com/platform/frameworks/base/+/83546a83edd5073d43de6fc1dd8400291ec0f7c0/core/java/android/util/AtomicFile.java).
No fallback can be claimed for a damaged committed base once its predecessor
is gone. This fixture does not interrupt Android, test storage-controller
power loss, change backup policy, or exercise instant slots.

The payload is raw cartridge bytes, not a checksummed envelope. Correct
length does not authenticate content. In particular, EEPROM accepts 512 B
and 8 KiB; a raw 8 KiB save truncated to exactly 512 B cannot be distinguished
from a valid small EEPROM image by length alone. The separate
`bash java/check-eeprom.sh` fixture witnesses that ambiguity and also rejects
a one-byte-short stream for both EEPROM sizes without changing loaded bytes.
