"use strict";
// Pure emitted-method fixture; arbitrary synthetic addresses and values,
// no donated game binary, save or real Game instance.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),run=require("node:child_process").execFileSync;
const {source}=require("../quest-log-scene-table");
const q={kind:"quest-log-scene-event-table",rows:Array.from({length:42},(_,j)=>0x08001600+(j%5)*8),
    table:0x08001200,buffer:0x02032000,scene:0x02031000,stage:0x03003000,save:0x03003014,
    stride:0x668,offset:0x1868,eventMask:0xfff,eventCap:41,
    stack:[[12,0x02031000],[24,0x08003001],[28,0x03003000],[36,0x08003101],
        [44,0x08003201],[52,0x08003301]]};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"quest-scene-stub-")),j=process.env.JAVA||"java";
try{
    const java=`
package com.gba2apk.game;
class Emitted { ${source(q)} }
class Game {
  int[] R=new int[16]; int reads;
  java.util.Map<Integer,Integer> data=new java.util.HashMap<>();
  boolean copyStackWordAvailable(int o){return data.containsKey(R[13]+o);}
  int copyStackWord(int o){Integer v=data.get(R[13]+o);if(v==null)throw new AssertionError();return v;}
  int readProvedCartWord(int a,int v){reads++;return v;}
  void put(int p,int v){data.put(p,v);}
}
public class Probe {
  static void expect(Game g,int v){
    int n=g.reads;if(Emitted.target(g)!=v||g.reads-n!=(v<0?0:1))throw new AssertionError();
  }
  public static void main(String[] args){
    int[] offsets={${q.stack.map(x=>x[0]).join(",")}},links={${q.stack.map(x=>x[1]).join(",")}};
    for(int i=0;i<42;i++){
      Game g=new Game();int sp=g.R[13]=(i%2==0?0x03001000:0x02002000);
      int b=0x02003000,scene=i%4,head=b+0x1300+scene*0x668,stream=head+0x568,c=stream+2*(i%2);
      for(int j=0;j<6;j++)g.put(sp+offsets[j],links[j]);
      g.put(${q.scene},scene);g.put(${q.stage},1);g.put(${q.save},b);g.put(head,scene%2+1);
      int flags=i|0x7000,packed=(i%2==0?flags:flags<<16);g.put(c&~3,packed);
      g.R[0]=${q.table}+4*i;g.R[1]=${q.table};g.R[4]=c;g.R[7]=i%32;g.R[8]=${q.buffer};
      expect(g,0x08001600+8*(i%5));
      for(int j=0;j<6;j++){g.put(sp+offsets[j],links[j]+2);expect(g,-1);g.put(sp+offsets[j],links[j]);}
      g.R[0]+=4;expect(g,-1);g.R[0]-=4;
      g.R[4]+=1;expect(g,-1);g.R[4]-=1;
      g.R[4]+=256;expect(g,-1);g.R[4]-=256;
      g.R[7]=32;expect(g,-1);g.R[7]=i%32;
      g.put(head,0);expect(g,-1);g.put(head,2);
      g.put(c&~3,(i%2==0?42:42<<16));expect(g,-1);g.put(c&~3,packed);
      g.put(${q.scene},4);expect(g,-1);g.put(${q.scene},scene);
      g.put(${q.stage},0);expect(g,-1);g.put(${q.stage},1);
      g.data.remove(c&~3);expect(g,-1);
    }
    System.out.println("PASS all 42 synthetic rows, 630 denied controls; no real game data");
  }
}
`;
    fs.writeFileSync(path.join(dir,"Probe.java"),java);
    run(j,["-Xmx128m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-d",dir,path.join(dir,"Probe.java")],{stdio:"inherit"});
    run(j,["-Xmx64m","-XX:ActiveProcessorCount=1","-cp",dir,"com.gba2apk.game.Probe"],{stdio:"inherit"});
}finally{fs.rmSync(dir,{recursive:true,force:true});}
