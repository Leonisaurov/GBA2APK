"use strict";
// Dormant generated helper tested with invented scalars and RAM only.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),run=require("node:child_process").execFileSync;
const {source}=require("../quest-log-event-width");
const q={kind:"quest-log-event-width",lower:3,upper:42,base:0x08001100,
    repeatClearedId:33,counter:0x02025000,sizes:Array.from({length:40},(_,i)=>i===36?2:i===15?-1:4+2*(i%9)),
    stack:[[8,0x08000201],[24,0x02032000],[36,0x08000301],[40,0x03003000],
      [48,0x08000401],[56,0x08000501],[64,0x08000601]],
    dispatch:{buffer:0x02030000,scene:0x02032000,stage:0x03003000,save:0x03003010,
      stride:0x668,offset:0x1868,eventMask:0xfff}};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"quest-width-test-")),j=process.env.JAVA||"java";
try{
    fs.writeFileSync(path.join(dir,"Probe.java"),`
package com.gba2apk.game;
class Emitted { ${source(q)} }
class Game {
  int[] R=new int[16]; int reads;
  java.util.Map<Integer,Integer> ram=new java.util.HashMap<>();
  boolean copyStackWordAvailable(int o){return ram.containsKey(R[13]+o);}
  int copyStackWord(int o){Integer v=ram.get(R[13]+o);if(v==null)throw new AssertionError();return v;}
  int readProvedCartByte(int a,int v){reads++;return v;}
  void put(int p,int v){ram.put(p,v);}
}
public class Probe {
  static void expect(Game g,int v){
    int n=g.reads;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.ram);
    if(Emitted.width(g)!=v||g.reads-n!=(v<0?0:1)||!g.ram.equals(old))throw new AssertionError();
  }
  public static void main(String[] args){
    int[] offsets={${q.stack.map(x=>x[0]).join(",")}},links={${q.stack.map(x=>x[1]).join(",")}},sizes={${q.sizes.join(",")}};
    for(int id=3;id<=42;id++){
      Game g=new Game();int sp=g.R[13]=(id%2==0?0x03001000:0x02001000),b=0x02004000,scene=id%4,head=b+0x1300+scene*0x668;
      int start=head+0x568,p=start+2*(id%2),index=id%32,count=id==39?0:2,token=id|(count<<12),shift=(p&2)*8,packed=token<<shift;
      g.R[0]=${q.base}+id;g.R[1]=token;g.R[2]=id;g.R[3]=p;g.R[4]=id==33?0:count;
      g.R[5]=${q.counter}+4*index;g.R[7]=index;g.R[8]=${q.dispatch.buffer};g.R[9]=index;
      for(int i=0;i<offsets.length;i++)g.put(sp+offsets[i],links[i]);g.put(sp,p);
      g.put(${q.dispatch.scene},scene);g.put(${q.dispatch.stage},1);g.put(${q.dispatch.save},b);g.put(head,2);
      g.put(p&~3,packed);g.put(g.R[5],p);
      expect(g,sizes[id-3]);
      for(int i=0;i<offsets.length;i++){g.put(sp+offsets[i],0);expect(g,-1);g.put(sp+offsets[i],links[i]);}
      g.R[0]++;expect(g,-1);g.R[0]--;
      g.R[1]++;expect(g,-1);g.R[1]--;
      g.R[4]++;expect(g,-1);g.R[4]--;
      g.put(g.R[5],p+2);expect(g,-1);g.put(g.R[5],p);
      g.put(p&~3,(token^1)<<shift);expect(g,-1);g.put(p&~3,packed);
      g.R[9]=32;expect(g,-1);g.R[9]=index;
      g.R[3]=start+256;g.put(sp,g.R[3]);expect(g,-1);g.R[3]=p;g.put(sp,p);
      g.R[3]=start+254;g.put(sp,g.R[3]);g.put(g.R[5],g.R[3]);g.put(g.R[3]&~3,token<<16);
      expect(g,id==39?2:-1);
    }
    System.out.println("PASS 40 bounded synthetic lanes, denied protected lane, repeat-clear and scene limit, no mutation");
  }
}
`);
    run(j,["-Xmx128m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-d",dir,path.join(dir,"Probe.java")],{stdio:"inherit"});
    run(j,["-Xmx64m","-XX:ActiveProcessorCount=1","-cp",dir,"com.gba2apk.game.Probe"],{stdio:"inherit"});
}finally{fs.rmSync(dir,{recursive:true,force:true});}
