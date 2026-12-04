"use strict";
// Independent synthetic runtime guards. No ROM, saved game or Game instance.
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {source}=require("../quest-log-scratch-metadata");
const row=0x08000640,cell=0x08000350,links=[0x08000161,0x08000205,0x080002b5,0x08000321,0x08000449];
const q={kind:"quest-log-scratch-metadata",id:21,row,party:0x02004000,links,getterReturn:0x080006d1,sites:[
    {role:"language",source:0x08000905,value:8,link:0x08000711},
    {role:"growth",source:row+19,value:3},
    ...[57,123,12,0].map((value,offset)=>({role:"xp",source:cell+offset,value,link:0x08000741,offset})),
    {role:"friendship",source:row+18,value:60,link:0x08000761},
    {role:"origin",source:0x08000904,value:9,link:0x08000781},
    {role:"ability",source:row+23,value:15}
]};
const d=fs.mkdtempSync(path.join(os.tmpdir(),"quest-metadata-synth-")),java=process.env.JAVA||"java";
try{
    fs.writeFileSync(path.join(d,"Probe.java"),`
package com.gba2apk.game;
final class Emitted { ${source(q)} }
final class Game {
  int[] R=new int[16],stack=new int[64];
  boolean[] absent=new boolean[64]; int reads;
  boolean copyStackWordAvailable(int o){return o>=0&&o<256&&(o&3)==0&&!absent[o/4];}
  int copyStackWord(int o){if(!copyStackWordAvailable(o))throw new AssertionError("unavailable stack slot read");return stack[o/4];}
  int readProvedCartByte(int a,int v){reads++;return v;}
}
public class Probe {
  static void place(Game g,int i,int v){g.stack[i/4]=v;}
  static void test(Game g,int site,int result) {
    int n=g.reads;
    if(Emitted.read(g,site)!=result||g.reads-n!=(result<0?0:1))throw new AssertionError("unexpected proof at "+site);
  }
  public static void main(String[] args) {
    int[] links={${links.join(",")}},stems={0x08000711,0,0x08000741,0x08000741,0x08000741,0x08000741,0x08000761,0x08000781,0};
    int[] values={8,3,57,123,12,0,60,9,15},field={3,0,25,25,25,25,32,37,0},off={60,112,160,168,176};
    for(int s=0;s<9;s++){
      Game g=new Game();
      int d=field[s]==0?0:32, h=0x02001000; g.R[13]=(s&1)==0?0x03002000:0x02002000;
      g.R[7]=h;g.R[1]=21;g.R[5]=h+32;g.R[8]=h+32;
      g.R[0]=${row};g.R[10]=field[s];g.R[14]=s==7?${q.getterReturn}:stems[s];
      g.R[4]=s==0?0x08000905:s==6?${row+18}:s==7?0x08000904:${cell};
      for(int j=0;j<5;j++)place(g,off[j]+d,links[j]);place(g,36+d,h);
      if(d!=0){place(g,28,stems[s]);place(g,44,21<<16);}
      test(g,s,values[s]);
      for(int j=0;j<5;j++){
        int p=off[j]+d;place(g,p,links[j]+2);test(g,s,-1);place(g,p,links[j]);
      }
      int o=36+d;place(g,o,h+4);test(g,s,-1);place(g,o,h);g.absent[o/4]=true;test(g,s,-1);g.absent[o/4]=false;
      int p=d==0?0:4;g.R[p]++;test(g,s,-1);g.R[p]--;
      g.R[7]=${q.party};place(g,o,${q.party});test(g,s,-1);
      g.R[7]=h;place(g,o,h);
      if(d!=0){g.R[10]++;test(g,s,-1);g.R[10]--;place(g,44,22<<16);test(g,s,-1);}
      else {g.R[1]++;test(g,s,-1);}
    }
    System.out.println("PASS 9 synthetic metadata reads; wrong ancestry, slot, address, role, species and live-party overlaps denied");
  }
}
`);
    execFileSync(java,["-Xmx128m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-d",d,path.join(d,"Probe.java")],{stdio:"inherit"});
    execFileSync(java,["-Xmx64m","-XX:ActiveProcessorCount=1","-cp",d,"com.gba2apk.game.Probe"],{stdio:"inherit"});
    assert.equal(fs.existsSync(path.join(d,"fixture.gba")),false);
}finally{fs.rmSync(d,{recursive:true,force:true});}
