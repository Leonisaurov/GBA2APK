from pathlib import Path
import sys
d=Path(sys.argv[1])
combined=len(sys.argv)>2 and sys.argv[2]=="combined"
def patch(file,pairs):
    p=d/file;s=p.read_text()
    for a,b in pairs:
        assert s.count(a)==1,(file,a,s.count(a))
        s=s.replace(a,b)
    p.write_text(s)
patch("tools/recompiler.js",[
 ("const typedCrtArg=process.argv.includes(\"--typed-crt\");",
  """const typedCrtArg=process.argv.includes("--typed-crt");
const bgOptionArg=process.argv.indexOf("--experimental-bg-option-fields");
const bgOption=bgOptionArg<0?null:require("./bg-hook");
if(bgOption&&(!noCartridge||!javaDir))throw Error("requires detached Java");
const bgOptions=bgOption?.admit(rom,process.argv[bgOptionArg+1]);"""),
 ("      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);\n      lines.push(`  ${c.replace(/goto gba_dispatch;/g, \"return;\")}`);\n      if(auditPath&&(half",
  "      if(bgOption)c=bgOption.hook(bgOptions,a,c);\n      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);\n      lines.push(`  ${c.replace(/goto gba_dispatch;/g, \"return;\")}`);\n      if(auditPath&&(half"),
 ("  if(video)videoModule.emit(javaDir,rom,video.records);","  if(video)videoModule.emit(javaDir,rom,video.records);\n  if(bgOption)bgOption.emit(javaDir,bgOptions);")
])
p=d/"java/src/com/gba2apk/game/Game.java"
s=p.read_text()
driver="else {queueInit.before(key);objLive.before(key);spent=Program.run(this,key);}" if combined else "else spent=Program.run(this,key);"
patch("java/src/com/gba2apk/game/Game.java",[
 ("    java.util.function.IntConsumer blockObserver;","    java.util.function.IntConsumer blockObserver;\n    final BgOptionLease bgOptionLease=new BgOptionLease();\n    boolean bgOptionImeOff(){return (io[0x208]&1)==0;}"),
 (driver,"else {bgOptionLease.before(key);"+("queueInit.before(key);objLive.before(key);" if combined else "")+"spent=Program.run(this,key);}"),
 ("        irqResume=R[15]|N;","        bgOptionLease.clear();\n        irqResume=R[15]|N;"),
 ("        int t=serial,keysControl=raw16(io,0x132);","        bgOptionLease.clear();\n        int t=serial,keysControl=raw16(io,0x132);")
])
