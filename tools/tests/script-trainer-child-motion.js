"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {spawnSync}=require("node:child_process"),{sourceAbsent}=require("../script-trainer-child-motion");
for(const d of [0,0x100]){
    const ctx=0x03000e00+d,sp=0x03007000+d,root=0x0200a000+d,arena=0x02006000+d,
        base=0x08150000+d,end=base+512,address=0x02002002+d,cell=0x08152100+d,site=0x08064000+d,
        cursor=0x08153003+d,lr=0x08052131+d,applyLink=0x08052159+d,runnerLink=0x08052211+d,
        actor={id:8,arena,save:0x03001b00+d,group:4,number:3,header:0x02032000+d,events:0x08343000+d},
        q={kind:"trainer-child-motion",base,end,ctx,actor,reader:{id:0x800f,site,address,cell,cursor,lr,applyLink,runnerLink}},
        gone=5,flag=0xee1,mask=4,absent={...q,kind:"trainer-child-motion-absent",
            actor:{...actor,id:gone,flagOffset:flag,flagMask:mask}},absentCode=sourceAbsent(absent,"g.owner"),tag=actor.id|(actor.number<<8)|(actor.group<<16),map=actor.group|(actor.number<<8);
    t.ok(absentCode);t.equal(sourceAbsent(absent,""),null);
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"trainer-child-motion-"));
    try{
        const file=path.join(dir,"T.java");
        fs.writeFileSync(file,[
            "import java.util.*;class T {",
            "static class Game{int[] R=new int[16];Map<Integer,Integer> m=new HashMap<>();boolean owner=true;int reads;",
            "int copyStackWord(int d){return m.getOrDefault(R[13]+d,-1);}boolean copyStackWordAvailable(int d){return m.containsKey(R[13]+d);}",
            "int rb(int p){return m.getOrDefault(p,0);}int rh(int p){return rb(p);}int readProvedCartWord(int a,int w){reads++;return w;}void p(int a,int v){m.put(a,v);}}",
            absentCode,"static void y(boolean b){if(!b)throw new AssertionError();}",
            `public static void main(String[] s){Game g=new Game();int[] r=g.R;r[13]=${sp};r[1]=${cell};r[4]=r[6]=0x800f;r[5]=${ctx};r[14]=${lr};`,
            `g.p(${sp+4},${ctx});g.p(${sp+12},${lr});g.p(${sp+20},${applyLink});g.p(${sp+24},${ctx});g.p(${sp+32},${runnerLink});`,
            `g.p(${ctx},256);g.p(${ctx+8},${cursor});g.p(${ctx+92},${base});g.p(${ctx+96},${end});`,
            `g.p(${address&~3},0);g.p(${address},${actor.id});g.p(${actor.save},${root});g.p(${root+4},${map});g.p(${actor.header+4},${actor.events});`,
            ...Array.from({length:16},(_,i)=>`g.p(${arena+36*i},0);`),
            `g.p(${arena},1);g.p(${arena+8},${tag});`,
            `g.p(${address},${gone});y(trainerChildLastTalkedAbsent5(g,${cell},${site})==0);
              g.p(${root+(flag&~3)},0);g.p(${root+flag},${mask});y(trainerChildLastTalkedAbsent5(g,${cell},${site})==${address});`,
            `g.p(${arena+36},1);g.p(${arena+44},${(tag&~255)|gone});y(trainerChildLastTalkedAbsent5(g,${cell},${site})==0);
              g.p(${arena+44},${((tag&~255)|gone)^0x100});y(trainerChildLastTalkedAbsent5(g,${cell},${site})==${address});`,
            `g.p(${address},${actor.id});y(trainerChildLastTalkedAbsent5(g,${cell},${site})==0);g.p(${address},${gone});
              g.p(${root+flag},0);y(trainerChildLastTalkedAbsent5(g,${cell},${site})==0);g.p(${root+flag},${mask});
              g.p(${root+flag},${mask});
              for(int gpr:new int[]{1,4,5,6,14}){int v=r[gpr];r[gpr]+=1;y(trainerChildLastTalkedAbsent5(g,${cell},${site})==0);r[gpr]=v;}
              for(int addr:new int[]{${ctx},${ctx+8},${ctx+96},${actor.header+4},${root+4},${sp+4},${sp+12},${sp+20},${sp+24},${sp+32}}){
                int v=g.m.get(addr);g.p(addr,v+1);y(trainerChildLastTalkedAbsent5(g,${cell},${site})==0);g.p(addr,v);}
              g.owner=false;y(trainerChildLastTalkedAbsent5(g,${cell},${site})==0);y(g.reads==2);}}`
        ].join("\n"));
        const j=spawnSync("java",[file],{encoding:"utf8"});t.equal(j.status,0,j.stderr||String(j.error));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}

console.log("PASS absent actor path: exact hidden selection, other active actors unchanged, wrong room excluded");
