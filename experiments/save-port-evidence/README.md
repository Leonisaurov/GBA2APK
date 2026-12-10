# Marker-only EEPROM selection changes generated read semantics

Run `node experiments/save-port-evidence/check.js`. Three disposable
versions of a 512-byte original ARM fixture; no Java compilation,
emulator, third-party ROM, or product change.

The normal backend finds SDK marker prefixes by scanning raw bytes.
The detached `SAVE_KIND` precedence is FLASH1M, FLASH512/FLASH,
EEPROM, otherwise kind 0 (same as explicit SRAM); this is an
identification hint, not a proof of a chip or its use. Existing
audit separates marker-only/conflicts, but detached emission still
uses precedence. Cartridge-backed Game uses analogous Flash/EEPROM
string checks; it does not use Program's detached choice.

This fixture deliberately has no EEPROM driver or DMA. The inert,
not even version-numbered string `DEBUG: EEPROM_V_DIAGNOSTIC` makes
emission choose 3. At actual reachable ARM 0x080000c4, Java still
uses generic LDRH with literal-fed r0=0x0d000000. Under this build
Game's `eepromPort` names all 0x0d000000–0x0dffffff for ROM
length up to 16 MiB, and `rh` returns hardcoded 1 before ordinary
mapped data. In the tiny fixture without the debug marker the
same emitted read instead reaches the ordinary unmapped-bus
fallback (both bytes beyond Program.ROM_LENGTH return 0). This
is a consequence of the existing Java source; the probe validates
emission, not physical bus behavior. For larger ROMs Game narrows
the EEPROM aperture to 0x0dffff00–0x0dffffff; that distinction
matters when extending a general rule.

First safe compiler rule: mark this reachable, proven potential
read as unresolved/reject in a strict conversion with only
marker evidence for EEPROM. Do not disable EEPROM for regular
drivers or replace its open-bus behavior with a constant across
ordinary ROM windows. A future positive proof should bind the
actual DMA3 16-bit immediate protocol with rooted command frame
and controls, or a separately proven EEPROM idle-status poll
associated with that driver. Presence of a raw DMA-looking
word/port literal, any ASCII substring, or transfer length alone
cannot authorize reinterpretation. Absence of a marker is also
not evidence that a device is absent; the two controls merely
fall outside this narrow refusal scope. The out-of-port control
still keeps legacy kind 3 to demonstrate this is not a blanket
product change.
