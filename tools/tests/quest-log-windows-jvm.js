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

// Separate field callback after restoring the saved map. The same nine
// reads and print color lanes are owned only by the new stock stack.
for(const move of [0,0x180]){
    const p={...q,first:q.first+move,callbackCell:q.callbackCell+move,setup:q.setup+move};
    const restore={callback:0x08007001+move,mode:0x02036002+move,phase:0x03004100+move,
        stack:[[36,0x08008001+move],[40,0x08008011+move],[44,0x03004100+move],[48,0x08008021+move],[56,0x08008031+move]]};
    const holder=0x0202d002+move,arena=0x0202e000+move,palette=0x08009000+move,link=0x08009211+move;
    const style={kind:"quest-log-text-style",src:palette,holder,arena,link,rows:p.rows.map(x=>[x.lo,x.hi]),
        callbackCell:p.callbackCell,callback:p.callback,values:[1,2,9],stack:[[76,0x0800a001+move]]};
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"quest-normal-restore-"));
    try{
        fs.writeFileSync(path.join(tmp,"Probe.java"),`
class NativeQuestLogWindows { ${source(p,restore)} }
class NativeQuestLogTextStyle { ${require("../quest-log-text-style").source(style,null,true)} }
class NativeContinueObjectScriptLanes { static boolean mapIsRestored(Game g){return g.restored;} }
class Game {
 int[] R=new int[16];int reads; boolean restored=true;
 java.util.Map<Integer,Integer> mem=new java.util.HashMap<>();
 boolean copyStackWordAvailable(int o){return mem.containsKey(R[13]+o);}
 int copyStackWord(int o){return mem.get(R[13]+o);}
 int readProvedCartByte(int a,int v){reads++;return v;}
 int readProvedCartWord(int a,int v){reads++;return v;}
}
public class Probe {
 static void setup(Game g,int shift){
   g.mem.put(${p.callbackCell},${restore.callback});
   g.mem.put(${restore.mode-2},3<<16);g.mem.put(${restore.phase},3);
   int sp=g.R[13]=0x03007400;
   ${restore.stack.map(([o,v])=>`g.mem.put(sp+${o}+shift,${v});`).join("")}
 }
 static void check(Game g,int lane,int wanted,boolean printer){
   int n=g.reads;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
   int v=printer?NativeQuestLogTextStyle.read(g,lane):NativeQuestLogWindows.read(g,lane);
   if(v!=wanted||g.reads-n!=(wanted<0?0:1)||!old.equals(g.mem))throw new AssertionError("lane "+lane+" value "+v);
 }
 public static void main(String[] x){
   int[][] values=${"{"+p.rows.map(t=>"{"+[t.kind,t.width,t.height,t.width,t.height,t.lo,t.hi,t.width,t.height].join(",")+"}").join(",")+"}"};
   int[] rn={${p.sites.map(s=>s.rn).join(",")}};
   for(int j=0;j<3;j++)for(int i=0;i<9;i++){
      Game g=new Game();boolean add=i<7;setup(g,add?36:0);int sp=g.R[13],ptr=${p.first}+j*8;
      g.R[4]=ptr;g.R[5]=j;g.R[8]=ptr;g.R[rn[i]]=ptr;
      g.mem.put(sp+16,ptr);g.mem.put(sp+20,j);g.mem.put(sp+32,${(p.setup+22)|1});
      check(g,i,add&&j==1?-1:values[j][i],false);
      g.restored=false;check(g,i,-1,false);g.restored=true;
      for(int key:new int[]{${p.callbackCell},${restore.mode-2},${restore.phase},sp+(add?36:0)+36,sp+(add?36:0)+56}){
         int old=g.mem.remove(key);check(g,i,-1,false);g.mem.put(key,old);}
   }
   Game g=new Game(); setup(g,40);int sp=g.R[13],mask=0x00030201;
   g.R[6]=${palette};g.R[14]=${link};
   g.mem.put(${holder-2},mask<<16);g.mem.put(${holder+2},3);
   g.mem.put(sp+4,1);g.mem.put(sp+32,${holder});g.mem.put(sp+36,${link});
   g.mem.put(sp+40,1);g.mem.put(sp+44,2);g.mem.put(sp+48,${palette});g.mem.put(sp+52,0);
   ${p.rows.map((t,i)=>`g.mem.put(${arena+12*(i+1)},${t.lo});g.mem.put(${arena+12*(i+1)+4},${t.hi});`).join("")}
   for(int k=0;k<3;k++){
      check(g,k,new int[]{1,2,9}[k],true);g.restored=false;check(g,k,-1,true);g.restored=true;
      g.mem.put(sp+44,0);check(g,k,-1,true);g.mem.put(sp+44,2);
   }
 }
}
`);
        run(j,["-Xmx128m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-d",tmp,path.join(tmp,"Probe.java")],{stdio:"inherit"});
        run(j,["-Xmx64m","-XX:ActiveProcessorCount=1","-cp",tmp,"Probe"],{stdio:"inherit"});
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
console.log("PASS two relocated normal-Continue window and same-print-color scopes, separate map/state/stack controls");
