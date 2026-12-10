from pathlib import Path
import sys

d=Path(sys.argv[1])
for variant in (0,1,2):
    buf=bytearray()
    for y in range(160):
        source_y=(y + (504 if variant else 0)) % 512
        first=source_y<8
        last=source_y>=504
        for x in range(240):
            rgb=0x294a
            if x<8 and (first or last):
                if x%2==0:
                    rgb=0x001f if first else 0x03e0
                elif x%4==1:
                    rgb=0x7c00 if first else 0x7fe0
            buf.extend(((rgb>>s)&31)*255//31 for s in (0,5,10))
    (d/f'e{variant}.ppm').write_bytes(b'P6\n240 160\n255\n'+buf)
