"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const {execFileSync}=require("node:child_process"),k=require("../script-movement-effect");
assert.equal(k.prepare(Buffer.alloc(0),[],()=>false).sites.size,0);
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-effect-guards."));
const cells=[{site:0x08006016,program:0x08007000,select:0x08007800,callOp:11,endOp:12,
    callCell:0x0800802c,endCell:0x08008030,tag:0x08009801,commandTargets:[0x08009001,0x08009301],
    movement:0x08005400,action:29,actorArena:0x02005000,spriteBase:0x02008000,taskArena:0x03004000,
    cursorBase:0x02001000,taskCallback:0x08002001,arg:0x02002000,initialLink:0x08006011,
    actionLink:0x08002417,dispatcherLink:0x08002a1f,heldLink:0x08002c29,wrapperLinks:[0x08003019,0x08003059],
    body:true,manager:0x08006000,call:0x08009000,run:0x08009400,word:0x08009600}];
try{
    k.emit(tmp,cells);
    assert.ok(!k.source([{...cells[0],body:false}]).includes("static int opcode"));
    const c=cells[0];
    fs.writeFileSync(path.join(tmp,"Game.java"),`package com.gba2apk.game;
class Game {
  static final int P=${c.program}, S=${c.select}, ACT=${c.actorArena}, SPR=${c.spriteBase}+2*68,
      TASK=${c.taskArena}, CUR=${c.cursorBase}, EFFECT=${c.tag}, SP=0x03007000;
  int[] R=new int[16]; java.util.Map<Integer,Integer> ram=new java.util.HashMap<>();
  int overlay=-1, reads;
  void seed(int a,int v){ram.put(a,v);}
  boolean copyStackWordAvailable(int delta){return ram.containsKey(R[13]+delta);}
  int copyStackWord(int delta){return ram.getOrDefault(R[13]+delta,-1);}
  int rw(int a){reads++;return 17;}
  int rb(int a){reads++;return 18;}
  int readProvedCartWord(int a,int v){reads++;return overlay<0?v:overlay;}
  int readProvedCartByte(int a,int v){reads++;return overlay<0?v:overlay;}
  void same(int expected,int actual){if(expected!=actual)throw new AssertionError(expected+" != "+actual);}
  Game(){
    R[13]=SP;R[14]=${c.initialLink};R[0]=S;
    for(int i=0;i<16;i++){seed(ACT+36*i,0);seed(TASK+40*i+4,0);}
    seed(ACT,1);seed(ACT+4,2);seed(ACT+8,255);seed(ACT+28,${c.action});
    seed(SPR+44,0);seed(SPR+48,0);
    seed(SP+8,SPR);seed(SP+16,${c.actionLink});seed(SP+20,ACT);seed(SP+24,${c.dispatcherLink});
    seed(SP+28,ACT);seed(SP+32,${c.heldLink});seed(SP+48,${c.wrapperLinks[1]});
    seed(TASK,${c.taskCallback});seed(TASK+4,1);seed(TASK+8,0);
    for(int i=12;i<=24;i+=4)seed(TASK+i,0xFFFFFFFF);
    seed(CUR,${c.movement}+1);
  }
  public static void main(String[] ignored){
    Game g=new Game(); int[] r=g.R;
    g.same(P,NativeScriptMovementEffect.selector(g,S));
    g.ram.remove(TASK+12);g.same(17,NativeScriptMovementEffect.selector(g,S));g.seed(TASK+12,-1);
    g.overlay=P+8;g.same(P+8,NativeScriptMovementEffect.selector(g,S));g.overlay=-1;
    g.same(17,NativeScriptMovementEffect.selector(g,S+4));
    g.seed(SP+24,0x08002221);g.same(17,NativeScriptMovementEffect.selector(g,S));g.seed(SP+24,${c.dispatcherLink});
    g.seed(SP+8,SPR+68);g.same(17,NativeScriptMovementEffect.selector(g,S));g.seed(SP+8,SPR);
    g.seed(CUR,${c.movement});g.same(17,NativeScriptMovementEffect.selector(g,S));g.seed(CUR,${c.movement}+1);
    g.seed(ACT+36,1);g.seed(ACT+44,255);g.same(17,NativeScriptMovementEffect.selector(g,S));g.seed(ACT+36,0);
    g.seed(SP,P);r[5]=${c.callCell-4*c.callOp};
    g.same(${c.callOp},NativeScriptMovementEffect.opcode(g,P));
    g.same(${c.commandTargets[0]},NativeScriptMovementEffect.handler(g,${c.callCell}));
    g.same(17,NativeScriptMovementEffect.handler(g,${c.endCell}));
    g.seed(SP,P+5);r[14]=0x0800a001; // native nested BL does not restore initial LR
    g.same(${c.endOp},NativeScriptMovementEffect.opcode(g,P+5));
    g.same(${c.commandTargets[1]},NativeScriptMovementEffect.handler(g,${c.endCell}));
    g.same(18,NativeScriptMovementEffect.opcode(g,P+6));
    r[13]=SP-16;r[14]=${(c.run+10)|1};g.seed(SP,P+1);
    g.seed(SP-8,${(c.call+12)|1});g.seed(SP-4,${(c.manager+48)|1});
    for(int i=0;i<4;i++)g.same((EFFECT>>>(8*i))&255,NativeScriptMovementEffect.operand(g,P+1,i));
    g.overlay=39;g.same(39,NativeScriptMovementEffect.operand(g,P+1,2));g.overlay=-1;
    g.same(18,NativeScriptMovementEffect.operand(g,P+1,4));
    g.seed(SP-4,0x0800a001);g.same(18,NativeScriptMovementEffect.operand(g,P+1,3));
    g.same(21,g.reads);
  }
}
`);
    const j=process.env.JAVA||"java";
    execFileSync(j,["-Xmx96m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main",
        "-source","8","-target","8","-d",tmp,path.join(tmp,"Game.java"),path.join(tmp,"NativeScriptMovementEffect.java")],
        {stdio:"inherit"});
    execFileSync(j,["-cp",tmp,"com.gba2apk.game.Game"],{stdio:"inherit"});
    console.log("movement effect: semantic generated JVM selector, staged bytes, original fallback and overlays pass");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
