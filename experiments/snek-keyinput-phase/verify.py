from pathlib import Path
import sys
d=Path(sys.argv[1])
def lines(n):
    return [line.split() for line in (d/n).read_text().splitlines()]
def coords(n):
    return [tuple(map(int,l)) for l in lines(n)]
def observations(n,pc=None):
    return [(int(l[1]), int(l[-1],16)&255)
            for l in lines(n) if pc is None or l[2].lower()==pc]
j=coords('j.neutral')
m=coords('m.neutral')
assert len(j)==len(m)==16
assert [k[1:] for k in j]==[k[1:] for k in m]
assert [b[0]-a[0] for a,b in zip(j,m)]==[1,8,8,8,8,8,9,9,9,10,10,10,11,11,11,11]
assert observations('j.neutral.keys')==[(f,255) for f,*_ in j[1:]]
assert observations('m.neutral.keys','08000d9c')==[(f,255) for f,*_ in m[1:]]
assert observations('j.diagonal.keys')==[(231,159),(239,159),(247,159),(255,255)]
assert observations('m.diagonal.keys','08000d9c')==[(239,159),(247,159),(255,255),(263,255)]
print('PASS 15 neutral moves, identical coordinates; movement lag 8→11; diagonal release sampled on different turns')
