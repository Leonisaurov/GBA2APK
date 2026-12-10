from pathlib import Path
import sys
d=Path(sys.argv[1])
def patch(file,pairs):
    p=d/file;s=p.read_text()
    for a,b in pairs:
        assert s.count(a)==1,(file,a,s.count(a))
        s=s.replace(a,b)
    p.write_text(s)
a='const bgOptions=bgOption?.admit(rom,process.argv[bgOptionArg+1]);'
b='      if(bgOption)c=bgOption.hook(bgOptions,a,c);'
c='  if(bgOption)bgOption.emit(javaDir,bgOptions);'
patch("tools/recompiler.js",[
 (a,a+'\nconst mapDims=process.argv.includes("--experimental-map-dimensions")?require("./dimensions"):null;\nconst mapDimPlan=mapDims?.admit(rom,bgOptions);'),
 (b,b+'\n      if(mapDims)c=mapDims.hook(mapDimPlan,a,c);'),
 (c,c+'\n  if(mapDims)mapDims.emit(javaDir,mapDimPlan);')])
patch("java/src/com/gba2apk/game/Game.java",[
 ("    final BgOptionLease bgOptionLease=new BgOptionLease();","    final BgOptionLease bgOptionLease=new BgOptionLease();\n    final MapDims mapDims=new MapDims();"),
 ("else {bgOptionLease.before(key);","else {mapDims.before(key);bgOptionLease.before(key);"),
 ("        irqResume=R[15]|N;","        mapDims.clear();\n        irqResume=R[15]|N;"),
 ("        int t=serial,keysControl=raw16(io,0x132);","        mapDims.clear();\n        int t=serial,keysControl=raw16(io,0x132);")
])
