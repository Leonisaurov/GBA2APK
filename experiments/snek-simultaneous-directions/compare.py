from pathlib import Path
import sys
d=Path(sys.argv[1])
expect={
    '40':[(22,10),(22,9),(22,8),(22,7)],
    'c0':[(21,11),(20,11),(19,11),(18,11)],
    '60':[(22,10),(21,10),(21,9),(20,9)],
    '50':[(22,10),(23,10),(23,9),(24,9)],
    '30':[(21,11),(20,11),(19,11),(18,11)],
}
end_after_release={'60':(21,8),'50':(23,8)}
for release in ('250','268'):
    matches=0
    for mask,xy in expect.items():
        def events(prefix):
            return [tuple(map(int,l.split())) for l in (d/f'{prefix}-{mask}-{release}').read_text().splitlines()]
        j,m=events('j'),events('m')
        assert j[0]==(198,22,11) and m[0]==(199,22,11)
        assert j[1:]==[(231+8*i,*p) for i,p in enumerate(xy)],(mask,release,j)
        refxy=xy[:3]+[end_after_release.get(mask,xy[3])] if release=='250' else xy
        assert m[1:]==[(239+8*i,*p) for i,p in enumerate(refxy)],(mask,release,m)
        matches+=sum(x==y for x,y in zip(xy,refxy))
        print(f'release={release} mask={mask} JVM={xy} mGBA={refxy}')
    print(f'release={release} coordinates={matches}/20; mGBA +8 during movement and +1 board entry')
for mask in ('60','50'):
    shifted=[tuple(map(int,l.split())) for l in (d/f'm-{mask}-258').read_text().splitlines()]
    assert shifted[0]==(199,22,11)
    assert shifted[1:]==[(239+8*i,*p) for i,p in enumerate(expect[mask])]
print('mGBA alone, release shifted +8: both diagonal fourth coordinates match')
