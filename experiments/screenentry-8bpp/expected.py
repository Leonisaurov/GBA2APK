from pathlib import Path
import sys
d=Path(sys.argv[1])
colors=(0x001f,0x03e0,0x7c00,0x7fe0)
for variant,flips in enumerate((0,1,1)):
    buf=bytearray()
    for y in range(160):
        for x in range(240):
            rgb=0x294a
            if x<16 and y<16:
                u,v=x%8,y%8
                if flips and x>=8:u=7-u
                if flips and y>=8:v=7-v
                rgb=colors[(u>=4)+2*(v>=4)]
            buf.extend(((rgb>>s)&31)*255//31 for s in (0,5,10))
    (d/f'e{variant}.ppm').write_bytes(b'P6\n240 160\n255\n'+buf)
