from pathlib import Path
import sys

work=Path(sys.argv[1])

def read(name):
    rows=[s.split() for s in (work/name).read_text().splitlines()]
    return ([tuple(map(int, row)) for row in rows if len(row)==4],
            [tuple(map(int,row[1:])) for row in rows if row[0]=='slow'])

def difference(seq_a,seq_b,column):
    return [b[column]-a[column] for a,b in zip(seq_a,seq_b)]

def shape(phase):
    assert len(phase)>=2
    return 'fixed' if len(set(phase))==1 else 'diverges'

j,j_short=read('j')
m,m_short=read('m')
assert len(j)==len(m)==8 and len(j_short)==len(m_short)==4
for a,s in [(j,j_short),(m,m_short)]:
    assert [i for i, *_ in a]==list(range(1,9))
    assert [i for i, *_ in s]==list(range(1,5))
    assert all(line==160 for _,_,_,line in a+s)
    assert [r[1:] for r in s]==[r[1:] for r in a[1::2]]
    assert difference(a[:-1],a[1:],2)==[4389]*7
    assert difference(s[:-1],s[1:],2)==[8778]*3
frame_phase=difference(j,m,1)
tick_phase=difference(j,m,2)
assert frame_phase==[1]*8
# Devices boot differently. Do not bind a specific nonzero IRQ-entry phase.
assert shape(tick_phase)=='fixed'
different_cadence=difference(m[:4],m_short,2)
assert shape(different_cadence)=='diverges'
assert [b-a for a,b in zip(different_cadence,different_cadence[1:])]==[4389]*3
print(f'fixed VBlank cadence: mGBA host frame offset {frame_phase[0]}, Timer0 offset {tick_phase[0]} ticks; step 4389')
print(f'divergent control cadence on same Timer0: phase {different_cadence}, normal 4389 vs alternate 8778')
