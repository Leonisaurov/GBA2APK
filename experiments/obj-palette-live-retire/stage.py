from pathlib import Path
import sys
d=Path(sys.argv[1])
def patch(file,pairs):
    p=d/file;s=p.read_text()
    for a,b in pairs:
        assert s.count(a)==1,(file,a,s.count(a))
        s=s.replace(a,b)
    p.write_text(s)
patch("tools/recompiler.js",[
 ("const typedCrtArg=process.argv.includes(\"--typed-crt\");",
  """const typedCrtArg=process.argv.includes("--typed-crt");
const objLive=process.argv.includes("--experimental-live-obj")?require("./obj-live-hook"):null;
if(objLive){if(!noCartridge||!javaDir)throw Error("requires detached Java");objLive.admit(rom);}"""),
 ("      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);\n      lines.push(`  ${c.replace(/goto gba_dispatch;/g, \"return;\")}`);\n      if(auditPath&&(half",
  "      if(objLive)c=objLive.hook(a,c);\n      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);\n      lines.push(`  ${c.replace(/goto gba_dispatch;/g, \"return;\")}`);\n      if(auditPath&&(half"),
 ("  if(video)videoModule.emit(javaDir,rom,video.records);","  if(video)videoModule.emit(javaDir,rom,video.records);\n  if(objLive)objLive.emit(javaDir);")
])
patch("java/src/com/gba2apk/game/Game.java",[
 ("    java.util.function.IntConsumer blockObserver;","    java.util.function.IntConsumer blockObserver;\n    final ObjLive objLive=new ObjLive();"),
 ("            else spent=Program.run(this,key);","            else {objLive.before(key);spent=Program.run(this,key);}"),
 ("        irqResume=R[15]|N;","        objLive.clear();\n        irqResume=R[15]|N;"),
 ("        int t=serial,keysControl=raw16(io,0x132);","        objLive.clear();\n        int t=serial,keysControl=raw16(io,0x132);")
])
