"use strict";
const t=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {spawnSync}=require("node:child_process"),{prepare,prepareRival,source}=require("../script-starter-buffer-copy");
const R=0x08000000;
function fixture(z){
    const rom=Buffer.alloc(0x3800),at=p=>R+z+p,idx=p=>z+p,
        H=(p,...v)=>v.forEach((x,i)=>rom.writeUInt16LE(x,idx(p)+i*2)),
        W=(p,v)=>rom.writeUInt32LE(v,idx(p)),B=(p,...v)=>v.forEach((x,i)=>rom.writeUInt8(x,idx(p)+i)),
        L=(p,q)=>{const d=(q-p-4)>>1;H(p,0xf000|(d>>11&2047),0xf800|(d&2047));},
        lit=(p,r,q,v)=>{H(p,0x4800|r<<8|((q-((p+4)&~3))/4));W(q,v);};
    const runner=0x200,base=0x400,end=0x540,p=0x610,fn=0x700,half=0x800,get=0x840,res=0x900,
        copy=0xa40,slot=0xb00,table=0xc00,mode=0x03001000+z,save=mode+4,dst=0x02001800+z;
    const n=z?22:37,id=z?0x4031:0x4002;
    H(runner,0xb510,0x1c04,0x7860,0x2801,0xd019);
    H(runner+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    L(runner+106,runner+160);H(runner+110,0x0600,0x0e00,0x2801,0xd1e3);H(runner+160,0x4708);
    W(base+4*n,at(fn)|1);B(p,n,0);H(p+2,id);
    H(fn,0xb510,0x6881,0x780c,0x3101,0x6081);L(fn+10,half);H(fn+14,0x0400,0x0c00);
    L(fn+18,get);H(fn+22,0x0400,0x0c00);lit(fn+26,1,fn+56,at(slot));H(fn+28,0x00a4,0x1864,0x6822,0x210b,0x4341);
    lit(fn+38,0,fn+60,at(table));H(fn+40,0x1809,0x1c10);L(fn+44,copy);H(fn+48,0x2000,0xbc10,0xbc02,0x4708);
    H(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    H(get,0xb510,0x0400,0x0c04,0x1c20);L(get+8,res);H(get+12,0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708);
    H(copy,0xb500,0x1c03,0xe002,0x701a,0x3301,0x3101,0x780a,0x1c10,0x28ff,0xd1f8,0x20ff,0x7018,0x1c18,0xbc02,0x4708);
    H(res,0xb570,0x0400,0x0c04,0x1c26);lit(res+8,0,res+20,0x3fff);H(res+10,0x4284,0xd804,0x2000);
    H(res+24,0x0420,0x2800,0xdb4c);lit(res+30,0,res+48,mode);H(res+32,0x7800,0x2801,0xd006,0x2801,0xdd37);
    lit(res+154,0,res+176,save);H(res+156,0x0071);lit(res+158,2,res+180,0xffff9000);
    H(res+160,0x1889,0x6800,0x1840);
    W(slot,dst);W(slot+4,dst+32);W(slot+8,dst+52);
    const species=[1,4,7];B(table+11,67,68,255,253);B(table+44,1,2,3,4,5,6,7,8,9,10,255);B(table+77,11,12,13,255);
    const binding={base:at(base),end:at(end),runner:at(runner)},
        buffer={kind:"buffer-starter-species",offset:at(p),opcode:n,target:at(fn)|1,params:[1,2],operands:[0,id]},
        receipt={kind:"starter-reward-suffix",...binding,buffer,records:[{},buffer],
            give:{kind:"starter-give-native",...binding,species},
            bufferNative:{resolver:at(res),get:at(get),copy:at(copy),nameTable:at(table),stringBuffers:at(slot)}};
    return {rom,at,B,H,W,receipt,p,fn,res,copy,slot,table};
}
const plans=[];
for(const z of [0,0x300]){
    const f=fixture(z),q=prepare(f.rom,f.receipt,()=>false);
    t.ok(q);t.equal(q.slotSite,f.at(f.fn+32));t.equal(q.glyphSite,f.at(f.copy+12));
    t.deepEqual(q.rows.map(r=>r.bytes.length),[3,11,4]);plans.push(q);
    for(const bad of [f=>f.B(f.p+1,1),f=>f.H(f.fn+30,0x1865),f=>f.H(f.copy+12,0x7812),
        f=>f.H(f.res+40,0xdd36),f=>f.W(f.res+180,0xffff9002),f=>f.W(f.slot+4,0x0200181f),
        f=>f.B(f.table+54,1),f=>f.B(f.table+11,253),f=>f.receipt.bufferNative.copy+=2]){
        const x=fixture(z);bad(x);t.equal(prepare(x.rom,x.receipt,()=>false),null);
    }
    t.equal(prepare(f.rom,f.receipt,p=>p===q.slot),null);
    t.equal(prepare(f.rom,f.receipt,p=>p===q.rows[1].source),null);
}
function rivalFixture(z){
    const f=fixture(z),{at,B,H,W,receipt:reward}=f,bind={base:reward.base,end:reward.end,runner:reward.runner},
        p=f.p+0x20,previous=reward.buffer,vars=[0x4001,previous.operands[1],0x4042,0x4043],
        species=reward.give.species,ids=[5,6,7],branchIds=[1,0,2],labels=[1,2,0];
    const record=(where,opcode,target,kind,params=[],operands=[])=>{
        B(where,opcode);W(0x400+4*opcode,target|1);let start=where+1;
        params.forEach((n,i)=>{(n===1?B:n===2?H:W)(start,operands[i]);start+=n;});
        return {offset:at(where),opcode,target:target|1,kind,params,operands};
    };
    const row=record(p,previous.opcode,previous.target,"buffer-rival-starter-species",[1,2],[0,vars[2]]);
    const source=at(0x1900),text=record(p+4,11,at(0x1500),"message",[4],[source]),
        wait=record(p+9,12,at(0x1580),"message-wait"),remove=record(p-5,13,at(0x1600),"remove-rival-starter-object",[2],[vars[3]]);
    reward.records[2]=record(0x1800,11,at(0x1500),"message",[4],[at(0x1910)]);
    reward.records[3]=record(0x1805,12,at(0x1580),"message-wait");
    const rows=species.map((s,i)=>{
        const start=0x1a00+i*0x30,root=at(start),other=labels[i];
        return {root,frontier:root+20,localId:ids[i],records:[null,null,
            ...[i,s,species[other],ids[other]].map((v,j)=>record(start+5*j,14,at(0x1680),"var",[2,2],[vars[j],v]))]};
    });
    const choice={...bind,kind:"offline-object-choice-proof",rows};
    reward.give.choice=choice;
    const offset=at(p-15),approach={...bind,kind:"starter-rival-approach",reward,frontier:offset,selector:vars[0],
        branches:branchIds.map(i=>({selector:i,selection:rows[i]}))};
    const alternatives=[0,1,2].map(i=>({selector:i,row:rows[labels[i]],object:ids[labels[i]],species:species[labels[i]]}));
    const rival={...bind,kind:"starter-rival-dialogue",offset,frontier:at(p+10),approach,reward,
        selection:{...bind,choice},buffer:row,bufferNative:reward.bufferNative,remove,
        records:[null,null,null,remove,null,row,text,wait],alternatives,
        direct:{offset:text.offset,source,cursor:wait.offset}};
    return {...f,rival,p,rows};
}
for(const z of [0,0x300]){
    const f=rivalFixture(z),q=prepareRival(f.rom,f.rival,()=>false);
    t.ok(q);t.equal(q.rival,f.rival);t.equal(q.kind,"rival-starter-buffer-copy");t.equal(q.delta,0x1084);
    t.equal(q.cursor,f.at(f.p+4));t.deepEqual(q.rows.map(r=>r.id),[4,7,1]);
    t.equal(q.slotSite,prepare(f.rom,f.receipt,()=>false).slotSite);
    t.equal(q.destination,prepare(f.rom,f.receipt,()=>false).destination);
    t.equal(prepare(f.rom,f.rival,()=>false),null);
    plans.push(q);
    for(const bad of [
        x=>x.rival.approach.reward={...x.rival.reward},
        x=>x.rival.alternatives[0].row=x.rows[0],
        x=>x.rival.alternatives[0].species=7,
        x=>x.rival.alternatives[1].selector=x.rival.alternatives[0].selector,
        x=>x.rival.bufferNative={...x.rival.bufferNative},
        x=>x.rival.remove.offset++,
        x=>x.rival.direct.cursor--,
        x=>x.rival.frontier++,
        x=>x.H(x.p+2,x.receipt.buffer.operands[1]),
        x=>x.B(x.p+9,11),
        x=>x.W(x.p+5,x.at(0x1910)),
        x=>x.H(0x1a00+13,7),
        x=>x.H(0x1a00+18,5)
    ]){
        const x=rivalFixture(z);bad(x);t.equal(prepareRival(x.rom,x.rival,()=>false),null,bad.toString());
    }
    t.equal(prepareRival(f.rom,f.rival,p=>p===q.slot),null);
    t.equal(prepareRival(f.rom,f.rival,p=>p===q.rows[1].source),null);
}

if(process.argv.includes("--jvm")){
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"native-buffer-copy-"));
    try{
        const calls=plans.map((q,i)=>
            `caseOf(${i},${[q.slot,q.destination,q.slotReturn,q.copyReturn,q.runnerReturn,q.base,q.end,q.cursor,q.mode,q.save,q.delta,
                q.rows.find(r=>r.id===1).source,q.rows.find(r=>r.id===4).source].join(",")});`).join("");
        const java=source(plans).replace("package com.gba2apk.game;","");
        const host=`import java.util.*;
        class Game {
          int[] R=new int[16]; Map<Integer,Integer> mem=new HashMap<>(),over=new HashMap<>(); int reads;
          boolean copyStackWordAvailable(int d){return mem.containsKey(R[13]+d);}
          int copyStackWord(int d){return mem.getOrDefault(R[13]+d,-1);}
          int rb(int p){return mem.getOrDefault(p,-1);}
          int rw(int p){return rb(p);}
          int ldrh(int p){return rb(p);}
          int readProvedCartByte(int p,int b){reads++;return over.getOrDefault(p,b);}
          int readProvedCartWord(int p,int b){reads++;return over.getOrDefault(p,b);}
        }
        class Probe {
          static void eq(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
          static void caseOf(int id,int slot,int out,int sret,int cret,int rret,int base,int end,int pc,int mode,int save,int delta,int src1,int src4){
            Game g=new Game();int[] r=g.R;int sp=0x03007100,c=sp+128,sv=0x02010000;
            r[13]=sp;r[4]=slot;r[14]=sret;r[0]=1;
            g.mem.put(c,0x100);g.mem.put(c+8,pc);g.mem.put(c+92,base);g.mem.put(c+96,end);
            g.mem.put(sp,c);g.mem.put(sp+4,rret);g.mem.put(mode,0);g.mem.put(save,sv);g.mem.put(sv+delta,1);
            eq(NativeStarterBufferCopy.slot(g,slot,id),out);
            eq(NativeStarterBufferCopy.slot(g,slot+4,id),0);
            r[14]++;eq(NativeStarterBufferCopy.slot(g,slot,id),0);r[14]--;
            r[0]=4;eq(NativeStarterBufferCopy.slot(g,slot,id),0);r[0]=1;
            g.over.put(slot,out+1);eq(NativeStarterBufferCopy.slot(g,slot,id),0);g.over.clear();
            r[13]=sp-4;r[14]=cret;g.mem.put(sp-4,cret);r[3]=out;r[1]=src1;
            eq(NativeStarterBufferCopy.glyph(g,src1,id),67);
            r[3]++;r[1]++;eq(NativeStarterBufferCopy.glyph(g,src1+1,id),68);
            r[3]++;r[1]++;eq(NativeStarterBufferCopy.glyph(g,src1+2,id),255);
            r[3]++;r[1]++;eq(NativeStarterBufferCopy.glyph(g,src1+3,id),-1);
            g.mem.put(sv+delta,4);r[3]=out;r[1]=src1;eq(NativeStarterBufferCopy.glyph(g,src1,id),-1);
            r[1]=src4;g.over.put(src4+10,17);eq(NativeStarterBufferCopy.glyph(g,src4,id),-1);g.over.clear();
            eq(NativeStarterBufferCopy.glyph(g,src4,id),1);
            r[3]=out+10;r[1]=src4+10;eq(NativeStarterBufferCopy.glyph(g,src4+10,id),255);
            g.mem.put(mode,1);eq(NativeStarterBufferCopy.glyph(g,src4+10,id),-1);g.mem.put(mode,0);
            g.mem.put(c+8,pc+1);eq(NativeStarterBufferCopy.glyph(g,src4+10,id),-1);g.mem.put(c+8,pc);
            g.mem.put(sp-4,0);eq(NativeStarterBufferCopy.glyph(g,src4+10,id),-1);
          }
          public static void main(String[] a){${calls}}
        }`;
        const file=path.join(dir,"Probe.java");fs.writeFileSync(file,"import java.util.*;\n"+host.slice(host.indexOf("class Probe"))+"\n"+host.slice(host.indexOf("class Game"),host.indexOf("class Probe"))+"\n"+java);
        const run=spawnSync("java",[file],{encoding:"utf8"});t.equal(run.status,0,run.stderr||String(run.error||""));
    }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
console.log("PASS stock player/rival BUFFERSPECIES copy, two relocated layouts each, 52 structural negatives"+(process.argv.includes("--jvm")?", 64 JVM guards":""));
