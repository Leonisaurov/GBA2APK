# Detached Flash sector polling contract, diagnostic only

Run with the clean, trusted libretro build of mGBA
[26b7884](https://github.com/mgba-emu/mgba/tree/26b7884bc25a5933960f3cdcd98bac1ae14d42e2):
`node tools/tests/detached-flash-sector-poll-gap.js /path/to/mgba_libretro.so`.
The generated ARM and Thumb cartridges, layouts, offsets and sentinel data
are synthetic. No cartridge is present for Java compilation or execution.
This is not a specification of any physical Flash chip.

## Separate two contracts

* **Pinned mGBA compatibility.** [Read and command state](https://github.com/mgba-emu/mgba/blob/26b7884bc25a5933960f3cdcd98bac1ae14d42e2/src/gba/savedata.c#L366-L470)
  check the current sector **offset**, not the physical bank, for an active
  scheduled settling event and return 0x5f. Erasing eagerly fills the
  selected physical bank's sector; switching banks temporarily exposes the
  same busy mask, but must not erase the other bank. The handler schedules a
  30,000-cycle sector event, a source-documented estimate. Chip erase uses
  another handler without that scheduling; byte program schedules the shared
  event with a different duration. Do not generalize this fixture to those
  commands. The [serializer](https://github.com/mgba-emu/mgba/blob/26b7884bc25a5933960f3cdcd98bac1ae14d42e2/src/gba/savedata.c#L700-L742)
  records command/unlock state, bank, sector and relative event deadline.
* **Device model.** [SST39LF/VF family data sheet](https://ww1.microchip.com/downloads/en/DeviceDoc/S71150.pdf#page=3)
  specifies DQ7 data polling and DQ6 toggling for its devices; it does not
  establish the complete read byte 0x5f or mGBA's bank-offset masking. The
  family has a typical 18 ms sector erase, not a universal cycle constant.
  It is a concrete comparator, not proof for the MX29L512/MX29L010 IDs
  returned by this runtime or for a Panasonic/Sanyo device.

## Gate a future candidate

Current default device advancement follows translated block accounting, and
the opt-in checkpoint backend does not admit cartridge save reads (its
halfword gate only admits DISPSTAT and Timer0). Measuring elapsed time with
the EEPROM decrement pattern would not prove Flash boundary parity here.

1. Define a named opt-in stock-compatibility profile, not a hardware default.
   Keep array storage distinct from the read status overlay. Latch the timer
   only on a confirmed legal sector erase, and decide conflict with other
   commands explicitly rather than sharing the EEPROM counter.
2. Use elapsed **guest hardware cycles**, not frame count, Java time, number
   of polls or a guessed delay in translated blocks. Define whether each
   memory transaction sees the expired event at equality, then establish
   exact access-phase evidence at deadline−1, deadline, deadline+1 in ARM
   and Thumb, with different WAITCNT settings. Reject equal PC/block
   positions as evidence unless bus phases agree.
3. Preserve the active profile, relative deadline, sector offset, active
   bank and the pending command in a versioned CPU state, or explicitly
   refuse in-flight snapshots. Never put status bytes into a battery save.
   Include pre-command/open-unlock and mid-busy round trips, a snapshot
   resumed after crossing a frame boundary, and version migration.
4. Negative cases: aborted unlock, unsupported confirm/invalid bank,
   alternate same-offset bank and adjacent sector, a later valid re-erase,
   program/chip erase following sector erase, and SRAM/EEPROM unaffected.
   Only accept production parity after those paths and boundary comparisons.
