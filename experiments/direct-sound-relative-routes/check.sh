#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "$0")" && pwd)
root=$(realpath "${1:?repository checkout}")
classes=$(realpath "${2:?existing detached classes}")
core=$(realpath "${3:?verified mGBA 0.10.5 libretro core}")
j=${JAVA:-java}
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT
(cd "$classes/com/gba2apk/game" && sha256sum -c <<'SHA'
73f9ca74ac03f9e06508a8205dfc1ba7da0b161c370d3f6a730540dd192bb42d  Game.class
dee61d362853fcc42979c9853f3e5a92145a4c4735718fe466132c363d7f1982  Program.class
SHA
)
printf '%s  %s\n' 1ebfd9fe60ead75a5f949b617775a38febffd0cc13ac4f0eef14ab9cc1b6602f "$core" | sha256sum -c -
"$j" -Xmx96m -XX:ActiveProcessorCount=1 -m jdk.compiler/com.sun.tools.javac.Main \
  -cp "$classes" -d "$tmp" "$here/RouteProbe.java"
"$j" -Xmx96m -XX:ActiveProcessorCount=1 -cp "$classes:$tmp" com.gba2apk.game.RouteProbe
node - "$root/tools/tests/make-direct-sound-gain.js" "$tmp" <<'JS'
const fs=require("node:fs"), Module=require("node:module");
const file=process.argv[2], dir=process.argv[3];
let source=fs.readFileSync(file,"utf8");
const begin=source.indexOf("const cases={"), end=source.indexOf("};",begin);
if(begin<0||end<0)throw new Error("Fixture generator layout changed");
const cases={};
for(const b of [false,true])for(const route of [1,2,3])for(const full of [0,1])
    cases[`${+b}-${route}-${full}`]=[route<<8,full,32,32768,false,b];
source=source.slice(0,begin)+"const cases="+JSON.stringify(cases)+source.slice(end+1);
process.argv[2]=dir;
(new Module(file))._compile(source,file);
JS
PYTHONPATH="$root/tools/tests" python3 -B - "$tmp" "$core" <<'PY'
from compare_direct_sound_gain import metric
from compare_psg_mgba import native
from pathlib import Path
import sys
d,core=map(Path,sys.argv[1:])
for fifo in (0,1):
    values={}
    for route in (1,2,3):
        for full in (0,1):
            pcm, rate=native(core, d/f"{fifo}-{route}-{full}.gba", stereo=True)
            values[route,full]=[metric(channel, rate)["f512"][1] for channel in zip(*pcm)]
    for route in (1,2,3):
        for channel,bit in enumerate((2,1)):
            half=values[route,0][channel]
            full=values[route,1][channel]
            if route & bit:
                assert abs(half/full-.5)<.01
                assert abs(full/values[3,1][channel]-1)<.01
                print(f"mGBA fifo={fifo} route={route} side={channel} half/full={half/full:.8f}")
            else:
                assert half<1 and full<1
PY
