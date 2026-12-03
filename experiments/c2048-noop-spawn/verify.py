from pathlib import Path
import sys

work = Path(sys.argv[1])

def events(name):
    rows = [l.split() for l in (work / name).read_text().splitlines()]
    assert [int(p[0]) for p in rows] == [145, 171, 197, 223, 249]
    assert [int(p[2]) for p in rows] == [4,4,4,8,16], (name,[p[2] for p in rows])
    return [(int(p[1], 16), tuple(map(int, p[3:]))) for p in rows]

def move(board, vertical):
    indices = ([list(range(i, 16, 4)) for i in range(4)] if vertical
               else [list(range(i, i+4)) for i in range(0, 16, 4)])
    result = [0]*16
    for line in indices:
        tiles = [board[p] for p in line if board[p]]
        out = []
        while tiles:
            item = tiles.pop(0)
            if tiles and tiles[0] == item:
                tiles.pop(0)
                item += 1
            out.append(item)
        for p, item in zip(line, out):
            result[p] = item
    return tuple(result)

def validate(j, j_neutral, m, m_neutral):
    assert j == j_neutral == m == m_neutral
    assert j[1] == j[2] and move(j[1][1], vertical=True) == j[1][1]

    def spawn(i, vertical, slot):
        oldseed, before = j[i-1]
        seed, after = j[i]
        expected = move(before, vertical)
        assert seed != oldseed and expected != before
        changes = [p for p in range(16) if after[p] != expected[p]]
        assert changes == [slot] and expected[slot] == 0 and after[slot] == 1
        return expected

    spawn(1, True, 3)
    assert spawn(3, False, 11)[:4] == (2,2,0,0)
    assert spawn(4, False, 12)[:4] == (3,0,0,0)
    assert j[-1][1][0] == 3


j = events('noop.j')
validate(j, events('neutral.j'), events('noop.m'), events('neutral.m'))

def mutate(rows, event, *, seed=None, slot=None, tile=None):
    out = rows[:]
    oldseed, board = rows[event]
    board = list(board)
    if slot is not None:
        board[slot] = tile
    out[event] = (oldseed if seed is None else seed, tuple(board))
    return out

def rejects(*runs):
    try:
        validate(*runs)
    except AssertionError:
        return
    raise AssertionError('mutated replay passed')

# All four traces agreeing is not enough for these invalid outcomes.
for bad in [mutate(j,2,seed=j[2][0]^1), mutate(j,4,slot=12,tile=0),
            mutate(j,4,slot=13,tile=1), mutate(j,4,slot=0,tile=2)]:
    rejects(bad,bad,bad,bad)
rejects(j,j,j,mutate(j,3,slot=11,tile=2))
print('PASS C 2048: no-op unchanged board+RNG vs neutral, modeled merges and one spawn per accepted move; five rejected mutants')

for frame in (197,223,249):
    images={key:(work / f'{key}.{frame}').read_bytes()
            for key in ('noop.j','noop.m','neutral.j','neutral.m')}
    reference=images['neutral.m']
    for key,im in images.items():
        assert len(im)==len(reference)==240*160*3
        pixels=sum(im[i:i+3]!=reference[i:i+3] for i in range(0,len(im),3))
        print(f'F{frame} {key}: {pixels}/38400 different RGB555 pixels')
        assert pixels==0, (frame,key,pixels)
