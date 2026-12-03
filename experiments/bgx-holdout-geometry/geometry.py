from pathlib import Path
from PIL import Image
import sys

expected, measured = map(Path,sys.argv[1:])
photo=Image.open(expected).convert('RGB')
assert photo.size==(1083,724)
def bright_line(y):
    points=[x for x in range(photo.width) if min(photo.getpixel((x,y)))>210]
    assert points and points==list(range(points[0],points[-1]+1))
    return sum(points)/len(points)
first=bright_line(3)
below=[bright_line(y) for y in (10,100,350,700,719)]
assert first<photo.width*0.01
assert all(0.53<x/photo.width<0.55 for x in below)
assert len(set(below))==1

magic,size,depth,data=measured.read_bytes().split(b'\n',3)
assert (magic,size,depth,len(data))==(b'P6',b'240 160',b'255',240*160*3)
for y in range(160):
    line=data[y*720:(y+1)*720]
    assert [x for x in range(240) if all(v>>3==31 for v in line[3*x:3*x+3])]==[0]
print('Full-frame JVM/mGBA agree, but both pin the bright stripe at the left edge.')
print(f'Author expected image has a distinct lower stripe at {100*below[0]/photo.width:.1f}% of width (near x129); not pixel-comparable as a photo.')
