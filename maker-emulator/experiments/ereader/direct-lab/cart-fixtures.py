#!/usr/bin/env python3
"""Generate original 512-byte e-Reader and ordinary guest cartridges."""
from pathlib import Path
import struct, sys
where = Path(sys.argv[1])
for name, header in [('reader', b'PSAE'), ('ordinary', b'TST0')]:
    rom = bytearray(512)
    struct.pack_into('<I', rom, 0, 0xea00002e) # B 0xc0
    rom[0xac:0xb0], rom[0xb2] = header, 0x96
    # r0=KEYINPUT, r1=cart scanner control. Wait for A (active-low).
    # Then write SCAN and request the first scanline. Wait for B and lower SCAN.
    words = (0xe59f0034,0xe59f1034,0xe1d020b0,0xe3120001,0x1afffffc,
             0xe3a02010,0xe5c12000,0xe3a02000,0xe5c12001,
             0xe1d020b0,0xe3120002,0x1afffffc,0xe3a02000,0xe5c12000,0xeafffffe,
             0x04000130,0x0e00ffb0)
    struct.pack_into('<'+'I'*len(words),rom,0xc0,*words)
    (where/(name+'.gba')).write_bytes(rom)
