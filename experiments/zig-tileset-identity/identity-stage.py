from pathlib import Path
import sys
d=Path(sys.argv[1])
def patch(file,pairs):
    p=d/file;s=p.read_text()
    for a,b in pairs:
        assert s.count(a)==1,(file,a,s.count(a))
        s=s.replace(a,b)
    p.write_text(s)
a='const mapDimPlan=mapDims?.admit(rom,bgOptions);'
b='      if(mapDims)c=mapDims.hook(mapDimPlan,a,c);'
c='  if(mapDims)mapDims.emit(javaDir,mapDimPlan);'
patch("tools/recompiler.js",[
 (a,a+'\nconst setIdentity=process.argv.includes("--experimental-tileset-identity")?require("./identity"):null;\nconst setPlan=setIdentity?.admit(rom,mapDimPlan);'),
 (b,b+'\n      if(setIdentity)c=setIdentity.hook(setPlan,a,c);'),
 (c,c+'\n  if(setIdentity)setIdentity.emit(javaDir,setPlan);')])
patch("java/src/com/gba2apk/game/Game.java",[
 ("    final MapDims mapDims=new MapDims();","    final MapDims mapDims=new MapDims();\n    final TileSetIdentity tilesetIdentity=new TileSetIdentity();"),
 ("else {mapDims.before(key);","else {tilesetIdentity.before(key);mapDims.before(key);"),
 ("        irqResume=R[15]|N;","        tilesetIdentity.clear();\n        irqResume=R[15]|N;"),
 ("        int t=serial,keysControl=raw16(io,0x132);","        tilesetIdentity.clear();\n        int t=serial,keysControl=raw16(io,0x132);")])
