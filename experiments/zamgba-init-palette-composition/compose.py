from pathlib import Path
import sys
d, palette = map(Path,sys.argv[1:])
# Queue's staging has already run. Reuse palette's exact Node overlay recipe,
# but combine its Game boundary hooks instead of installing a competing driver.
s=(palette/"stage.py").read_text()
assert s.count('patch("java/src/com/gba2apk/game/Game.java",[')==1
s=s.split('patch("java/src/com/gba2apk/game/Game.java",[')[0]
exec(compile(s,str(palette/"stage.py"),"exec"))
p=d/"tools/recompiler.js"
s=p.read_text()
anchor="      if(objLive)c=objLive.hook(objPlan,a,c);"
assert s.count(anchor)==1
s=s.replace(anchor,anchor+'''
      if(objLive&&a===objPlan.header)
        c="g.composePaletteBoundary(false); "+c;
      if(objLive&&a===objPlan.branch)
        c=c+" g.composePaletteBoundary(true);";''')
p.write_text(s)
p=d/"java/src/com/gba2apk/game/Game.java"
s=p.read_text()
replacements=[
 ("    final QueueInit queueInit=new QueueInit();",
  """    final QueueInit queueInit=new QueueInit();
    final ObjLive objLive=new ObjLive();
    boolean objLiveImeOff(){return (io[0x208]&1)==0;}
    java.util.function.IntConsumer compositionPaletteWitness;
    void composePaletteBoundary(boolean exit){
        if(compositionPaletteWitness!=null)compositionPaletteWitness.accept(exit?1:0);
    }"""),
 ("else {queueInit.before(key);spent=Program.run(this,key);}","else {queueInit.before(key);objLive.before(key);spent=Program.run(this,key);}"),
 ("        queueInit.clear();\n        irqResume=R[15]|N;","        queueInit.clear();objLive.clear();\n        irqResume=R[15]|N;"),
 ("        queueInit.clear();\n        int t=serial","        queueInit.clear();objLive.clear();\n        int t=serial")
]
for a,b in replacements:
    assert s.count(a)==1,(a,s.count(a))
    s=s.replace(a,b)
p.write_text(s)
