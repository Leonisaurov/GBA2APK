"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {discover,lookupBody}=require("../script-rival-battle-initial-motion"),R=0x08000000;
function fixture(shift){
    const r=Buffer.alloc(0x3000),a=n=>R+n+shift,h=(n,v)=>r.writeUInt16LE(v,n+shift),w=(n,v)=>r.writeUInt32LE(v>>>0,n+shift),b=(n,v)=>r[n+shift]=v;
    const seq=(p,x)=>x.forEach((op,i)=>{if(op!==null)h(p+2*i,op);});
    const bl=(p,d)=>{const s=d-p-4;h(p,0xf000|s>>12&2047);h(p+2,0xf800|s>>1&2047);};
    const lit=(p,reg,q,v)=>{const k=(a(q)-((a(p)+4)&~3))/4;assert(Number.isInteger(k)&&k>=0&&k<=255);
        h(p,0x4800|reg<<8|k);w(q,v);};
    const base=0xc0,end=base+0x400,runner=0x600,common=0x810,apply=0x1000,wait=0x10c0,wr=0x1100,
        ad=0x1180,bank=0x1d00,init=0x1300,tick=0x1400,done=0x1470,lookup=0x1480,lut=0x1e65,
        header=0x2000,events=0x2100,objects=0x2200,coordinate=0x2300,id=9;
    const opcode=[0xc7,0x33,0x4f,0x51];[0x10d0,0x10e0,apply,wait].forEach((p,i)=>w(base+4*opcode[i],a(p)|1));
    const record=(off,kind,operands)=>({offset:a(off),target:a(off===common?0x10d0:0x10e0)|1,
        opcode:off===common?opcode[0]:opcode[1],kind,operands});
    b(common,opcode[0]);b(common+1,0);b(common+2,opcode[1]);h(common+3,300);b(common+5,0);
    const oldApply=0x780,oldWait=0x787;
    b(oldApply,opcode[2]);b(oldWait,opcode[3]);lit(apply+34,1,0x1060,0x03004600);
    seq(apply+36,[0x680a,0x7951,0x7912]);h(wait,0x4770);h(wr,0x4770);
    seq(ad,[0xb510,0x1c04,null,0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,0x0092,0x1812,0x6812,0x1c20]);
    lit(ad+4,2,0x11a0,a(bank));bl(ad+26,0x11b0);h(0x11b0,0x4710);
    seq(lookup,[0x0600,0x0e00,null,0x1840,0x7800,0x4770]);lit(lookup+4,1,0x1498,a(lut));b(lut+1,16);b(lut+2,27);
    seq(init,[0xb570,0x4646,0xb440,0x4680,0x1c0e,0x1c11,0x1c1c,0x9d05,0x0609,0x0e09,0x0624,0x0e24,0x042d,0x0c2d]);
    bl(init+28,0x13c0);seq(init+32,[0x4640,0x1c31,0x1c22]);bl(init+38,0x13c0);h(0x13c0,0x4770);
    seq(init+42,[0x1c32,0x322c,0x7811,0x2041,0x4240,0x4008,0x7010,0x2001,0x8670,0x86b5,0xbc08,0x4698,0xbc70,0xbc01,0x4700]);
    seq(tick,[0xb500,0x8e88,0x3801,0x8688,0x0400,0x2800,0xd001,0x2000,0xe008,
        0x2002,0x8648,0x1c0a,0x322c,0x7810,0x2140,0x4308,0x7010,0x2001,0xbc02,0x4708]);
    seq(done,[0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770]);
    for(let i=0;i<2;i++){
        const n=common+6+i*10,s=0x1900+4*i,code=0x24+i,row=0x1da0+i*12,fn=0x1500+i*0x40,dir=i+1;
        b(n,opcode[2]);h(n+1,i?255:id);w(n+3,a(s));b(n+7,opcode[3]);h(n+8,0);
        b(s,code);b(s+1,0xfe);w(bank+4*code,a(row));w(row,a(fn)|1);w(row+4,a(tick)|1);w(row+8,a(done)|1);
        seq(fn,[0xb530,0xb081,0x1c04,0x1c0d,0x2000|dir]);bl(fn+10,lookup);
        seq(fn+14,[0x1c03,0x061b,0x0e1b,0x2004,0x9000,0x1c20,0x1c29,0x2200|dir]);bl(fn+30,init);
        seq(fn+34,[0x1c20,0x1c29]);bl(fn+38,tick);seq(fn+42,[0x0600,0x0e00,0xb001,0xbc30,0xbc02,0x4708]);
    }
    const tiles=Array.from({length:3},(_,i)=>{
        const ty=coordinate+16*i,entry=0x940+16*i;w(ty+12,a(entry));b(entry+6,5);w(entry+7,a(common));
        return {addr:a(ty),entry:a(entry)};
    });
    w(header+4,a(events));b(events,1);b(events+2,3);w(events+4,a(objects));w(events+12,a(coordinate));b(objects,id);
    const worldPlans=[{groups:[0],records:[[0,a(events)]],headerBegin:a(header),objectRows:new Map([[a(objects),[]]]),
        coordinates:new Map(tiles.map(t=>[t.addr,[]])),events:new Map([[a(events),{pointers:[a(objects),0,a(coordinate)],counts:[1,0,3]}]])}];
    const shared={base:a(base),end:a(end),runner:a(runner)},trigger={...shared,kind:"rival-battle-coordinate-trigger",
        release:{...shared,kind:"starter-rival-field-release",dialogue:{approach:{id}}},group:0,number:0,header:a(header),events:a(events),
        tiles,common:a(common),opening:{offset:a(common),frontier:a(common+6),records:[
            record(common,"save-replace-lifecycle-state",[0]),record(common+2,"queue-original-scene-song",[300,0])]}};
    const previous={kind:"offline-structure-only",object:{id:255,slots:16,stride:36},task:{slots:16,stride:4,callback:a(0x1800)|1,worker:a(0x1820),read:a(0x1820+72)},
        action:{dispatcher:a(ad)},apply:{handler:a(apply)|1,address:a(oldApply)},wait:{handler:a(wait)|1,address:a(oldWait),continuation:a(wr)|1}};
    const mutate=[common+1,common+5,common+7,common+13,common+17,common+23,0x1901,0x1905,
        0x1500+20,0x1540+28,lookup+8,init+58,tick+6,done+2,objects,coordinate+12,bank+4*0x25].map(x=>x+shift);
    return {r,context:{trigger,previous,worldPlans},mutate,lookup:a(lookup+8),start:a(common+6),frontier:a(common+26)};
}
const rows=[];
let witnessCases=0;
function checkWitnessReceipts(f,q){
    const descriptors=q.streams.map(({action:{dispatcher,handlers:[h]}})=>({
        dispatcher,bank:h.cell-4*h.action,cell:h.cell,row:h.row,entries:[...h.entries],
    }));
    const directions=q.lookups.map(({site,table,address,value})=>({site,table,address,value}));
    const calls=[];
    const exact=(candidates,d)=>candidates.some(x=>JSON.stringify(x)===JSON.stringify(d));
    const permit={
        witnessRow:d=>{calls.push(["row",d]);return exact(descriptors,d);},
        witnessDirection:d=>{calls.push(["direction",d]);return exact(directions,d);},
    };
    const spans=descriptors.flatMap(d=>[[d.cell,4],[d.row,12]]).concat(directions.map(d=>[d.address,1]));
    const protectedSpans=xs=>(a,n)=>xs.some(([p,w])=>a<p+w&&p<a+n);
    const protectedBacking=protectedSpans(spans);
    const checked=(args,deny=protectedBacking,rom=f.r,expected=null)=>{
        witnessCases++;
        return assert.deepEqual(discover(rom,{...f.context,...args},deny),expected);
    };
    checked({},protectedBacking);
    checked({witnessRow:permit.witnessRow});
    checked({witnessDirection:permit.witnessDirection});
    calls.length=0;
    checked(permit,protectedBacking,f.r,q);
    assert.deepEqual(calls,[
        ["row",descriptors[0]],["direction",directions[0]],
        ["row",descriptors[1]],["direction",directions[1]],
    ]);
    assert.deepEqual(lookupBody(discover(f.r,{...f.context,...permit},protectedBacking)),lookupBody(q));
    calls.length=0;
    checked(permit,()=>false,f.r,q);
    assert.deepEqual(calls,[],"available backing does not require a witness");
    for(const [name,select] of [
        ["witnessRow",d=>d.cell===descriptors[0].cell],
        ["witnessDirection",d=>d.address===directions[0].address],
    ]){
        checked({...permit,[name]:select});
        checked({...permit,[name]:()=>1});
    }

    // Neither witness callback has authority over a script command, a stream,
    // or an unrelated interval, even if an opt-in callback says true.
    for(const [p,n] of [...q.records.map(x=>[x.offset,1]),...q.streams.map(x=>[x.movement.start,2])]){
        calls.length=0;
        checked(permit,protectedSpans([...spans,[p,n]]));
        assert.deepEqual(calls,[],"script denial happens before any backing witness");
    }
    // A valid Thumb direction lookup over a modified byte is discoverable
    // without a fence, but the old exact backing witness cannot vouch for it.
    const changedDirection=Buffer.from(f.r);
    changedDirection[directions[1].address-R]^=1;
    assert(discover(changedDirection,f.context,()=>false));
    checked(permit,protectedBacking,changedDirection);

    // A structurally equivalent but relocated descriptor is also a different
    // protected backing claim even when its three tagged callbacks agree.
    const changedRow=Buffer.from(f.r),row=descriptors[1].row,relocated=row+32;
    changedRow.copy(changedRow,relocated-R,row-R,row-R+12);
    changedRow.writeUInt32LE(relocated,descriptors[1].cell-R);
    assert(discover(changedRow,f.context,()=>false));
    checked(permit,protectedSpans([...spans,[relocated,12]]),changedRow);

    // Witnesses attest compatibility of data ownership; they cannot replace
    // original structural instructions or validate a bad callback tag.
    const changedCode=Buffer.from(f.r);
    changedCode.writeUInt16LE(0x2007,(descriptors[0].entries[0]&~1)-R+8);
    checked({witnessRow:()=>true,witnessDirection:()=>true},protectedBacking,changedCode);
    const changedTag=Buffer.from(f.r);
    changedTag.writeUInt32LE(descriptors[0].entries[0]&~1,descriptors[0].row-R);
    checked({witnessRow:()=>true,witnessDirection:()=>true},protectedBacking,changedTag);
}
for(const shift of [0,0x400]){
    const f=fixture(shift),q=discover(f.r,f.context);
    assert(q);assert.equal(q.offset,f.start);assert.equal(q.frontier,f.frontier);assert.equal(q.records.length,4);
    assert.deepEqual(q.records.map(x=>x.offset),[f.start,f.start+7,f.start+10,f.start+17]);
    assert.equal(q.streams[0].object.id,9);assert.equal(q.streams[1].object.id,255);
    assert.deepEqual(q.lookups.map(x=>x.site),[f.lookup,f.lookup]);
    for(const j of f.mutate){const bad=Buffer.from(f.r);bad[j]^=1;assert.equal(discover(bad,f.context),null,j.toString(16));}
    assert.equal(discover(f.r,f.context,(a,n)=>a===q.lookups[1].address&&n===1),null);
    assert.equal(discover(f.r,f.context,(a,n)=>a===q.streams[0].movement.start&&n===2),null);
    checkWitnessReceipts(f,q);
    rows.push(q);
}
if(process.argv.includes("--jvm")){
    const d=fs.mkdtempSync(path.join(os.tmpdir(),"battle-motion-lut."));
    try{
        fs.writeFileSync(path.join(d,"Probe.java"),`
class Probe {
 static int read(int k,Game g,int[] R){switch(k){
 ${rows.map((q,i)=>`case ${i}: ${lookupBody(q)} return R[0];`).join("\n")}
 default:throw new AssertionError();}}
 public static void main(String[] args){
   int[][] v={${rows.flatMap(x=>x.lookups.map(p=>"{"+[p.address,p.table,p.link,p.value].join(",")+"}")).join(",")}};
   for(int j=0;j<v.length;j++)for(int k=0;k<6;k++){
     Game g=new Game();int[] r=new int[16],a=v[j];
     r[0]=a[0];r[1]=a[1];r[14]=a[2];g.backing=a[3];
     if(k==1)r[0]^=1;if(k==2)r[1]++;if(k==3)r[14]^=2;if(k==4)r[14]=v[j^1][2];
     if(k==5)g.overlay=true;
     g.at=r[0];int got=read(j/2,g,r);boolean valid=k==0||k==5;
     if(got!=(valid?(k==5?188:a[3]):99)||g.raw!=(valid?0:1)||g.reads!=(valid?1:0))throw new AssertionError(j+":"+k);
   }
 }
}
class Game {
 int at,raw,reads,backing;boolean overlay;
 int rb(int a){if(a!=at)throw new AssertionError();raw++;return 99;}
 int readProvedCartByte(int a,int b){if(a!=at||b!=backing)throw new AssertionError();reads++;return overlay?188:b;}
}
`);
        require("node:child_process").execFileSync("java",[path.join(d,"Probe.java")],{stdio:"inherit"});
    }finally{fs.rmSync(d,{recursive:true,force:true});}
}
console.log("rival battle initial movement: two relocations, 38 structural negatives, "+witnessCases+" witness controls"+(process.argv.includes("--jvm")?", 24 JVM LUT controls":""));
