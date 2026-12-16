"""Independent phase brackets for the two runtimes; do not compare equal frame timing."""
from pathlib import Path
import sys

root=Path(sys.argv[1])
def events(prefix, route):
    rows=[tuple(map(int,x.split())) for x in (root/f"{prefix}-{route}").read_text().splitlines()]
    assert rows and all(len(row)==3 for row in rows), (prefix,route)
    assert rows[0][0]<214 and rows[0][1:]==(22,11), (prefix,route,rows)
    assert all(0<f<=320 and y==11 for f,_,y in rows), (prefix,route,rows)
    assert all(b[0]>a[0] and b[1]==a[1]-1 for a,b in zip(rows,rows[1:])), (prefix,route,rows)
    return rows

for engine in ("java","stock"):
    run,held,resume=[events(engine,route) for route in ("running","held","resume")]
    assert held==resume[:len(held)], (engine,held,resume)
    assert all(f<=255 for f,_,_ in held), (engine,held)
    assert any(255<f<285 for f,_,_ in run), (engine,run)
    resumed=resume[len(held):]
    assert resumed and all(f>=285 for f,_,_ in resumed), (engine,resume)
    assert resumed[0][1:]==(held[-1][1]-1,held[-1][2]), (engine,resumed)
print("PASS Snek pause and resume: both engines keep the board paused and move only after the second Start")
