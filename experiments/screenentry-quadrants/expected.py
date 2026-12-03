from pathlib import Path
import sys

d=Path(sys.argv[1])
for flips in (0,1):
    buf=bytearray()
    for y in range(160):
        for x in range(240):
            rgb=0x294a
            if x<16 and y<16:
                east,south=x>=8,y>=8
                u,v=x%8,y%8
                if flips and east:u=7-u
                if flips and south:v=7-v
                texel=1+(u>=4)+2*(v>=4)
                bank=2+east+2*south
                rgb=(bank<<10)|(texel<<5)|texel
            buf.extend(((rgb>>s)&31)*255//31 for s in (0,5,10))
    (d/f'e{flips}.ppm').write_bytes(b'P6\n240 160\n255\n'+buf)
