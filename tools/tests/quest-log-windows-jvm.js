"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),run=require("node:child_process").execFileSync;
const {source}=require("../quest-log-windows");
const q={kind:"quest-log-window-rows",first:0x08001000,callbackCell:0x03005000,callback:0x08002001,setup:0x08003000,
    stack:[[36,0x08004007],[40,0x08004107],[44,0x08004207],[48,0x08004307],[52,0x03005004],
        [56,0x08004407],[64,0x08004507],[72,0x08004607]],
    rows:[{kind:1,width:7,height:4,lo:0x07010201,hi:0x00410204,generic:false},
          {kind:2,width:5,height:3,lo:0x05030302,hi:0x00510503,generic:true},
          {kind:3,width:9,height:2,lo:0x09010703,hi:0x00610a02,generic:false}],
    sites:[[0,0,1],[2,3,1],[2,4,1],[2,3,1],[2,4,1],[3,0,4],[3,4,4],[4,3,1],[4,4,1]]
        .map(([rn,offset,width])=>({rn,offset,width}))};
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"quest-window-test-")),j=process.env.JAVA||"java";
try{
    fs.writeFileSync(path.join(dir,"Probe.java"),`
package com.gba2apk.game;
class Emitted { ${source(q)} }
class Game {
 int[] R=new int[16]; int reads;
 java.util.Map<Integer,Integer> mem=new java.util.HashMap<>();
 boolean copyStackWordAvailable(int o){return mem.containsKey(R[13]+o);}
 int copyStackWord(int o){Integer x=mem.get(R[13]+o);if(x==null)throw new AssertionError();return x;}
 int readProvedCartByte(int a,int v){reads++;return v;}
 int readProvedCartWord(int a,int v){reads++;return v;}
}
public class Probe {
 static void test(Game g,int h,int v){
   int n=g.reads; java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
   if(Emitted.read(g,h)!=v||g.reads-n!=(v<0?0:1)||!g.mem.equals(old))throw new AssertionError("site "+h);
 }
 public static void main(String[] args){
   int[] slots={${q.stack.map(x=>x[0]).join(",")}},links={${q.stack.map(x=>x[1]).join(",")}},rns={${q.sites.map(s=>s.rn).join(",")}};
   int[][] expect={${q.rows.map(t=>"{"+[t.kind,t.width,t.height,t.width,t.height,t.lo,t.hi,t.width,t.height].join(",")+"}").join(",")}};
   for(int row=0;row<3;row++)for(int h=0;h<9;h++){
      Game g=new Game();int p=${q.first}+8*row,sp=g.R[13]=row==1?0x02002000:0x03002000;
      boolean add=h<7;int delta=add?36:0;
      g.mem.put(${q.callbackCell},${q.callback});
      for(int k=0;k<slots.length;k++)g.mem.put(sp+slots[k]+delta,links[k]);
      g.R[8]=p;g.R[4]=p;g.R[5]=row;g.R[rns[h]]=p;
      g.mem.put(sp+16,p);g.mem.put(sp+20,row);g.mem.put(sp+32,${(q.setup+22)|1});
      test(g,h,add&&row==1?-1:expect[row][h]); // generic precedence
      for(int k=0;k<slots.length;k++){
        g.mem.put(sp+slots[k]+delta,0);test(g,h,-1);g.mem.put(sp+slots[k]+delta,links[k]);
      }
      g.R[rns[h]]++;test(g,h,-1);g.R[rns[h]]--;
      g.mem.put(${q.callbackCell},0);test(g,h,-1);g.mem.put(${q.callbackCell},${q.callback});
      if(add){g.mem.put(sp+20,3);test(g,h,-1);}else{g.R[5]=3;test(g,h,-1);}
   }
   System.out.println("PASS 27 synthetic combos, typed generic precedence, no writes and original fallback");
 }
}
`);
    run(j,["-Xmx128m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-d",dir,path.join(dir,"Probe.java")],{stdio:"inherit"});
    run(j,["-Xmx64m","-XX:ActiveProcessorCount=1","-cp",dir,"com.gba2apk.game.Probe"],{stdio:"inherit"});
}finally{fs.rmSync(dir,{recursive:true,force:true});}
