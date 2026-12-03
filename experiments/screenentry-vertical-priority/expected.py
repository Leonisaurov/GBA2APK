from pathlib import Path
import sys

d=Path(sys.argv[1])
for swapped in (0,1):
    buf=bytearray()
    for y in range(160):
        for x in range(240):
            rgb=0x294a
            if x<8 and y<16:
                four=(0x001f if y<8 else 0x03e0) if x%2==0 else None
                eight=(0x7c00 if y<8 else 0x7fe0) if x%4<2 else None
                a,b=(eight,four) if swapped else (four,eight)
                rgb=a if a is not None else b if b is not None else rgb
            buf.extend(((rgb>>s)&31)*255//31 for s in (0,5,10))
    (d/f'e{swapped}.ppm').write_bytes(b'P6\n240 160\n255\n'+buf)
