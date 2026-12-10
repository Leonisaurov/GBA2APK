"use strict";
const z=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os"),
    {spawnSync}=require("node:child_process"),{prepare,source}=require("../trainer-transition-row");
for(const d of [0,0x500]){
    const R=0x08000000,A=n=>R+d+n,rom=Buffer.alloc(d+0x4100),
        b=(p,v)=>rom.writeUInt8(v,d+p),h=(p,v)=>rom.writeUInt16LE(v,d+p),w=(p,v)=>rom.writeUInt32LE(v>>>0,d+p),
        hs=(p,...xs)=>xs.forEach((v,i)=>h(p+2*i,v)),
        bl=(p,q)=>{const n=q-p-4;hs(p,0xf000|(n>>12&2047),0xf800|(n>>1&2047));},
        lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);},
        cb=(p,op,q)=>h(p,op|((q-p-4)/2&255));
    const base=0x200,end=0x380,runner=0x500,handler=0x700,start=0x800,wrap=0x900,read=0xa00,
        modeR=0xb00,flagsR=0xb20,stub=0xb40,table=0x2000,mode=0x02005000+d,opponent=mode+2,flags=mode+4,battle=mode+8;
    w(base+4*93,A(handler)|1);
    hs(runner+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    bl(runner+106,stub);h(stub,0x4708);
    h(handler,0xb500);bl(handler+2,start);hs(handler+6,0x2001,0xbc02,0x4708);
    h(start,0xb510);lit(start+2,4,start+60,battle);hs(start+4,0x2008,0x6020);bl(start+8,modeR);
    hs(start+12,0x0600,0x0e00,0x2809);cb(start+18,0xd100,start+40);bl(start+20,flagsR);
    hs(start+24,0x2103,0x4001,0x2900);cb(start+30,0xd000,start+40);hs(start+32,0x6820,0x2110,0x4308,0x6020);
    lit(start+40,1,start+64,0x030030f0);lit(start+42,0,start+68,A(stub)|1);h(start+44,0x6088);
    bl(start+46,wrap);bl(start+50,stub);hs(start+54,0xbc10,0xbc01,0x4700);
    lit(modeR,0,modeR+8,mode);hs(modeR+2,0x7800,0x4770);
    lit(flagsR,0,flagsR+8,flags);hs(flagsR+2,0x8800,0x4770);
    h(wrap,0xb500);bl(wrap+2,read);hs(wrap+6,0x0600,0x0e00,0x2100);bl(wrap+12,stub);
    h(wrap+16,0x2007);h(wrap+22,0x2009);hs(wrap+28,0xbc01,0x4700);
    h(read,0xb570);lit(read+2,4,read+52,opponent);hs(read+4,0x8821,0x2080,0x00c0,0x4281);cb(read+12,0xd000,read+154);
    lit(read+14,1,read+56,A(table));hs(read+16,0x8822,0x0090,0x1880,0x00c0,0x1840,0x7841,0x2957);
    cb(read+30,0xd100,read+136);h(read+136,0x295a);cb(read+138,0xd100,read+144);
    hs(read+144,0x7e00,0x2501,0x2801,0xd100,0x2502);
    const ids=[3,9,13],rows=ids.map((id,i)=>{
        const p=table+40*id;b(p+1,81+i);b(p+24,0);return {id,row:A(p),doubles:false};});
    const parser={kind:"trainer-battle-parser-mode9",base:A(base),end:A(end),runner:A(runner),mode:9,modeRAM:mode,
        descRows:[{}, {dst:opponent}, {dst:flags}],records:ids.map((id,i)=>({offset:A(0x1600+20*i),operands:[9,id,3]}))},
        party={kind:"trainer-single-default-party-table",parser,trainerStride:40,trainerBase:A(table),rows,opponent,battle},
        input={party,handler:A(handler)|1},run=(a=input,f)=>prepare(rom,a,f),q=run();
    const encounter={kind:"rival-trainer-encounter",tag:A(handler)|1,offset:A(0x1800),frontier:A(0x1801),
        quest:{motion:{parser},ctx:0x03000eb0,frontier:A(0x1800)},records:[{target:A(handler)|1,opcode:93}],
        native:{battle,main:0x030030f0,callback:A(stub)|1,transition:A(wrap)}};
    const standalone=prepare(rom,{encounter,handler:encounter.tag});
    z.deepEqual(standalone?.rows,q?.rows);
    z.equal(prepare(rom,{encounter:{...encounter,native:{...encounter.native,callback:A(stub+2)|1}},handler:encounter.tag}),null);
    z.ok(q);z.deepEqual(q.readers.map(a=>a.plus),[1,24]);z.equal(q.rows.length,3);
    z.equal(run(input,p=>p===rows[0].row+1),null);
    for(const [p,v] of [[read+26,0x7840],[read+144,0x7e01],[start+36,0x0000]]){
        const old=rom.readUInt16LE(d+p);h(p,v);z.equal(run(),null);h(p,old);
    }
    for(const v of [0x57,0x5a]){
        const p=rows[0].row-A(0)+1; b(p,v);z.equal(run(),null);b(p,81);
    }
    const dir=fs.mkdtempSync(path.join(os.tmpdir(),"trainer-transition-row-"));
    try{
        const file=path.join(dir,"T.java"),sp=0x03006000,site=q.readers[0].site,site2=q.readers[1].site;
        fs.writeFileSync(file,[
            "import java.util.*; class T {static class Game {int[] R=new int[16];Map<Integer,Integer> m=new HashMap<>();boolean owns=true;int reads;",
            "int rw(int p){return m.getOrDefault(p,0);}int rb(int p){return rw(p);}int rh(int p){return rw(p);}",
            "int copyStackWord(int d){return rw(R[13]+d);}boolean copyStackWordAvailable(int d){return m.containsKey(R[13]+d);}",
            "int readProvedCartByte(int p,int v){reads++;return v;}void p(int a,int b){m.put(a,b);}}",
            source(q,"g.owns"),"static void req(boolean x){if(!x)throw new AssertionError();}",
            `public static void main(String[] s){Game g=new Game();g.R[13]=${sp};g.R[4]=${opponent};g.R[14]=${q.links[0]};`,
            ...[12,16,24,28].map((o,i)=>`g.p(${sp+o},${q.links[i]});`),
            `g.p(${mode},9);g.p(${flags},3);g.p(${battle},24);`,
            ...q.rows.map(r=>`g.p(${opponent},${r.id});g.R[2]=${r.id};g.R[0]=${r.row};g.R[1]=${q.table};
                req(trainerTransitionByte(g,${r.row+1},${site})==${r.classByte});g.R[1]=${r.classByte};req(trainerTransitionByte(g,${r.row+24},${site2})==0);
                req(trainerTransitionByte(g,${r.row+2},${site})<0);req(trainerTransitionByte(g,${r.row+25},${site2})<0);`),
            `g.R[1]=${q.table};for(int i:new int[]{0,2,4,14}){int v=g.R[i];g.R[i]=v+1;req(trainerTransitionByte(g,${rows[2].row+1},${site})<0);g.R[i]=v;}`,
            `for(int a:new int[]{${mode},${flags},${battle},${sp+12},${sp+16},${sp+24},${sp+28}}){
                int v=g.rw(a);g.p(a,v+1);req(trainerTransitionByte(g,${rows[2].row+1},${site})<0);g.p(a,v);}`,
            `g.R[1]=${q.rows[2].classByte}+1;req(trainerTransitionByte(g,${rows[2].row+24},${site2})<0);
            g.owns=false;req(trainerTransitionByte(g,${rows[2].row+1},${site})<0);req(g.reads==6);}}`
        ].join("\n"));
        const j=spawnSync("java",[file],{encoding:"utf8"});z.equal(j.status,0,j.stderr||String(j.error));
    }finally{fs.rmSync(dir,{force:true,recursive:true});}
}
console.log("PASS original trainer row +1/+24 scope in two relocated native ABI/JVM fixtures");
