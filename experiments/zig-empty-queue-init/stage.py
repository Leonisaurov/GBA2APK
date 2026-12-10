from pathlib import Path
import sys
d,root=map(Path,sys.argv[1:])
src=(root/"experiments/zig-startup-long-copy/long-copy.js").read_text()
cut="if(process.argv[2]==='--inspect'){"
assert src.count(cut)==1
src=src.split(cut)[0].replace("return {src,dst,n,reads,order,bytes:[...b.subarray(off,off+n)],ret:", "return {j,src,dst,n,reads,order,ret:")
assert "return {j," in src and "subarray(off,off+n)" not in src
(d/"tools/queue-copy-proof.js").write_text(src+"module.exports={proof,slices};\n")
def patch(file,pairs):
    p=d/file;s=p.read_text()
    for a,b in pairs:
        assert s.count(a)==1,(file,a,s.count(a))
        s=s.replace(a,b)
    p.write_text(s)
patch("tools/recompiler.js",[
 ("const typedCrtArg=process.argv.includes(\"--typed-crt\");",
  """const typedCrtArg=process.argv.includes("--typed-crt");
const queueArg=process.argv.indexOf("--experimental-typed-queue-init");
const queueHook=queueArg<0?null:require("./queue-hook");
if(queueHook&&(!noCartridge||!javaDir))throw Error("requires detached Java");
const queuePlan=queueHook?.admit(rom,Number(process.argv[queueArg+1]));"""),
 ("      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);\n      lines.push(`  ${c.replace(/goto gba_dispatch;/g, \"return;\")}`);\n      if(auditPath&&(half",
  "      if(queueHook)c=queueHook.hook(queuePlan,a,c);\n      lines.push(`  /* 0x${a.toString(16)}: ${asm} */`);\n      lines.push(`  ${c.replace(/goto gba_dispatch;/g, \"return;\")}`);\n      if(auditPath&&(half"),
 ("  if(video)videoModule.emit(javaDir,rom,video.records);","  if(video)videoModule.emit(javaDir,rom,video.records);\n  if(queueHook)queueHook.emit(javaDir,queuePlan);")
])
patch("java/src/com/gba2apk/game/Game.java",[
 ("    java.util.function.IntConsumer blockObserver;","    java.util.function.IntConsumer blockObserver;\n    final QueueInit queueInit=new QueueInit();\n    boolean queueBootstrapImeOff(){return (io[0x208]&1)==0;}\n    java.util.function.IntConsumer zigWriteWitness;"),
 ("            else spent=Program.run(this,key);","            else {queueInit.before(key);spent=Program.run(this,key);}"),
 ("        irqResume=R[15]|N;","        queueInit.clear();\n        irqResume=R[15]|N;"),
 ("        int t=serial,keysControl=raw16(io,0x132);","        queueInit.clear();\n        int t=serial,keysControl=raw16(io,0x132);"),
 ("    private void store(int a,int v,FragmentedThumbCode.Ticket receipt){","    private void store(int a,int v,FragmentedThumbCode.Ticket receipt){\n        if(zigWriteWitness!=null)zigWriteWitness.accept(a);")
])
