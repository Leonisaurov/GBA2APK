"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {execFileSync:run}=require("node:child_process"),{source,prepareGetter}=require("../quest-log-action-callback"),a=require("node:assert/strict");
const java=process.env.JAVA||"java";
for(const rel of [0,0x280]){
    const q={kind:"quest-log-action-callback",id:35,tag:0x08002001+rel,at:0x08004100+rel,table:0x08004074+rel,
        links:[0x08003001+rel,0x08003101+rel],outer:0x08005001+rel,invoke:0x08005201+rel,
        cell:0x02036000+rel,callback:0x08005301+rel,clock:0x02036010+rel,counter:0x02036100+rel,
        event:0x02036200+rel,scene:0x02036300+rel,save:0x03005000+rel,stride:0x668,offset:0x1868};
    const R=0x08000000,rom=Buffer.alloc(0x6800),g=R+0x2250+2*rel,base=R+0x6100+rel,at=base+q.id,call=q.tag-1+6;
    const h=(p,v)=>rom.writeUInt16LE(v,p-R),w=(p,v)=>rom.writeUInt32LE(v,p-R);
    const delta=g-call-4;
    h(call,0xf000|((delta>>12)&2047));h(call+2,0xf800|((delta>>1)&2047));
    for(const [i,v] of [0x0400,0x0c00,0,0x8853,0,0x1880,0x7800,0x3804,0x4358,0x3004,0x1809,0x1c08,0x4770].entries())h(g+2*i,v);
    const lit=(p,slot,v)=>{h(p,0x4a00|((slot-((p+4)&~3))>>2));w(slot,v);};
    lit(g+4,g+32,q.event);lit(g+8,g+36,base);rom[at-R]=6;
    Object.assign(q,{step:R+0x4500+rel,tick:R+0x4600+rel});
    const width={kind:"quest-log-event-width",base,lower:35,sizes:[6],counter:q.counter,dispatch:{scene:q.scene,save:q.save}};
    const getter=prepareGetter(rom,{width,action:q});
    a(getter);a.equal(getter.site,g+12);
    a.equal(prepareGetter(rom,{width,action:q},(p,n)=>p===at&&n===1),null);
    rom[at-R]=8;a.equal(prepareGetter(rom,{width,action:q}),null);rom[at-R]=6;
    h(g+12,0x7801);a.equal(prepareGetter(rom,{width,action:q}),null);h(g+12,0x7800);
    w(g+32,q.event+4);a.equal(prepareGetter(rom,{width,action:q}),null);w(g+32,q.event);
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gba-recap-action-fixture."));
    try{
        fs.writeFileSync(path.join(dir,"Probe.java"),`
class Emitted { ${source(q,getter)} }
class Game {
 int[] R=new int[16];int reads;
 java.util.Map<Integer,Integer> mem=new java.util.HashMap<>();
 boolean copyStackWordAvailable(int o){return mem.containsKey(R[13]+o);}
 int copyStackWord(int o){return mem.get(R[13]+o);}
 int readProvedCartByte(int p,int v){if(p!=${at}||v!=6)throw new AssertionError();reads++;return v;}
 int readProvedCartWord(int at,int val){if(at!=${q.at}||val!=${q.tag})throw new AssertionError();reads++;return val;}
}
public class Probe {
 static void check(Game g,boolean tick,int expect){
    int before=g.reads;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
    if(Emitted.target(g,tick)!=expect||g.reads-before!=(expect<0?0:1)||!g.mem.equals(old))
       throw new AssertionError("tick="+tick);
 }
 static void width(Game g,int want){
    int before=g.reads;java.util.Map<Integer,Integer> old=new java.util.HashMap<>(g.mem);
    if(Emitted.width(g)!=want||g.reads-before!=(want<0?0:1)||!g.mem.equals(old))throw new AssertionError("width");
 }
 public static void main(String[] x){
    for(boolean tick:new boolean[]{false,true})for(int reps:new int[]{0,3,15})for(int high:new int[]{0,2}){
        Game g=new Game();int[] r=g.R;
        int sp=r[13]=0x03007800,save=0x02002000,scene=2,idx=17,p=save+${q.offset}+scene*${q.stride}+4+high;
        int tag=${q.tag},link=tick?${q.links[1]}:${q.links[0]};
        r[0]=${q.at};r[14]=link;r[1]=tick?${q.table}:${q.id};r[2]=tick?p:${q.table};r[4]=tick?${q.event}:p;
        g.mem.put(sp+4,link);g.mem.put(sp+16,${q.outer});g.mem.put(sp+24,${q.invoke});
        g.mem.put(${q.cell},${q.callback});g.mem.put(${q.clock},idx<<8);
        g.mem.put(${q.counter}+4*idx,p);g.mem.put(${q.scene},scene);g.mem.put(${q.save},save);
        g.mem.put(save+0x1300+scene*${q.stride},2);
        g.mem.put(p&~3,((reps<<12)|${q.id})<<(high*8));g.mem.put(${q.event},(1<<16)|(reps<<8)|${q.id});
        check(g,tick,tag);
        for(int key:new int[]{sp+4,sp+16,sp+24,${q.cell},${q.clock},${q.counter}+4*idx,${q.scene},${q.save},
            save+0x1300+scene*${q.stride},p&~3}){
            int old=g.mem.remove(key);check(g,tick,-1);g.mem.put(key,old);}
        if(tick){g.mem.put(${q.event},(16<<16)|(reps<<8)|${q.id});check(g,tick,-1);}
        for(int reg:new int[]{0,1,2,4,14}){r[reg]^=4;check(g,tick,-1);r[reg]^=4;}
        r[0]=${at};r[1]=p;r[2]=${base};r[3]=tick?1:0;r[4]=tick?${q.event}:p;r[14]=${getter.call};
        g.mem.put(sp,r[4]);g.mem.put(sp+16,tick?${getter.tickReturn}:${getter.startReturn});
        g.mem.put(sp+24,link);g.mem.put(sp+36,${q.outer});g.mem.put(sp+44,${q.invoke});
        g.mem.put(${q.event},(r[3]<<16)|(reps<<8)|${q.id});
        width(g,6);
        for(int key:new int[]{sp,sp+16,sp+24,sp+36,sp+44,${q.cell},${q.clock},${q.event},p&~3}){
           int old=g.mem.remove(key);width(g,-1);g.mem.put(key,old);
        }
        for(int reg:new int[]{0,1,2,3,4,14}){r[reg]^=4;width(g,-1);r[reg]^=4;}

    }
 }
}
`);
        run(java,["-Xmx128m","-XX:ActiveProcessorCount=1","-m","jdk.compiler/com.sun.tools.javac.Main","-d",dir,
            path.join(dir,"Probe.java")],{stdio:"inherit"});
        run(java,["-Xmx64m","-XX:ActiveProcessorCount=1","-cp",dir,"Probe"],{stdio:"inherit"});
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS relocated exact stock action start/tick, width byte incompatibility and owner rejects, preserved state");
