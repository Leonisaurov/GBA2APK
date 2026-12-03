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
const sizeArg=process.argv.indexOf("--experimental-screenblock-count");
const sizeCount=sizeArg<0?null:require("./size-count");
if(sizeCount&&(!noCartridge||!javaDir))throw Error("requires detached Java");
const sizePlan=sizeCount?.admit(rom,Number(process.argv[sizeArg+1]));"""),
 ("      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);\n      lines.push(`  ${c.replace(/goto gba_dispatch;/g, \"return;\")}`);\n      if(auditPath&&(half",
  "      if(sizeCount)c=sizeCount.hook(sizePlan,a,c);\n      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);\n      lines.push(`  ${c.replace(/goto gba_dispatch;/g, \"return;\")}`);\n      if(auditPath&&(half"),
 ("  if(video)videoModule.emit(javaDir,rom,video.records);","  if(video)videoModule.emit(javaDir,rom,video.records);\n  if(sizeCount)sizeCount.emit(javaDir,sizePlan);")
])
patch("java/src/com/gba2apk/game/Game.java",[
 ("    java.util.function.IntConsumer blockObserver;","    java.util.function.IntConsumer blockObserver;\n    final SizeCount sizeCount=new SizeCount();\n    boolean sizeCountImeOff(){return (io[0x208]&1)==0;}"),
 ("            int spent;\n            if (key==IRQ_RETURN)", "            sizeCount.clear();\n            int spent;\n            if (key==IRQ_RETURN)")
])
