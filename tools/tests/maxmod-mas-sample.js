"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),ROM=0x08000000;
const directory=require("../maxmod-mas-directory"),api=require("../maxmod-mas-sample"),outDir=process.argv[2];
for(const [helper,bankStart,dest,body] of [[0x200,0x360,0x03001000,0x580],[0x3a0,0x1b0,0x03000030,0x620]]){
    const b=Buffer.alloc(0xc00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    [0x4b04,0x469c,0x68c3,0x4461,0x0089,0x6940,0x58cb,0x18c0,0x4770,0x46c0]
        .forEach((v,i)=>h(helper+2*i,v));
    w(helper+20,0x3fffffff);
    const veneer=0xb0,frequency=0x20,volPan=0x50,instructions=[];
    const op=(offset,v,width=2,thumb=true)=>{
        if(width===2)h(bankStart+offset,v);else if(!thumb)w(bankStart+offset,v);
        else{h(bankStart+offset,v>>>16);h(bankStart+offset+2,v&65535);}
        instructions.push({offset,width,thumb});
    };
    for(const [at,pre,post] of [
        [frequency,[0x7d71,0x4680,0x2900,0xd00d,0x0020],[0x8841,0x4642,0x0020,0x0089]],
        [volPan,[0x7d71,0x2900,0xd009,0x0020],[0x7803,0x73ab,0x7843,0x061a,0xd501,0x005b,0x70ab]],
    ]){
        pre.forEach((v,i)=>op(at-2*pre.length+2*i,v));
        op(at,0xf0000000|(0xf800+((veneer-at-4)>>1)),4,true);
        post.forEach((v,i)=>op(at+4+2*i,v));
    }
    op(veneer,0x4778);op(veneer+4,0xe59fc000,4,false);op(veneer+8,0xe12fff1c,4,false);
    w(bankStart+veneer+12,ROM+helper+1);
    const bank={source:ROM+bankStart,dest,bytes:0xc0,instructions};
    b.set([1,1,2,1],body);
    const offsets=[300,312,324,336];
    offsets.forEach((v,i)=>w(body+276+4*i,v));
    b.set([63,192],body+312);h(body+314,2090);h(body+322,18);
    b.set([27,64],body+324);h(body+326,65535);h(body+334,0x1234);
    const owner={bankSlot:0x03002100,bankCountSlot:0x03002108,bankAddress:ROM+0xe8,moduleCount:1,bankBytes:0x600,
        sampleOffsets:Array.from({length:20},(_,i)=>0x100+20*i),
        modules:[{address:ROM+body,bytes:0x300}]};
    const prepare=(image,banks=[bank])=>api.prepare(image,directory.prepare(image,[owner]),banks);
    const p=prepare(b),a=ROM+body+312,c=ROM+body+324,table=ROM+body+280;
    assert.equal(p.sites.size,3);assert.equal(p.records.size,2);
    assert.deepEqual(p.records.get(a),{body:ROM+body,table,index:0,volume:63,pan:192,frequencyQuarter:2090,extra:{vibRate:0,vibDepth:0,vibSpeed:0,globalVolume:0,externalId:18}});
    assert.equal(p.records.get(c).frequencyQuarter,65535);
    for(const [at,v,expect] of [[bankStart+frequency+4,0x8801,2],[bankStart+volPan+8,0x7883,1],
        [bankStart+veneer,0x4770,0]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(v,at);assert.equal(prepare(bad).sites.size,expect);
    }
    assert.equal(prepare(b,[{...bank,source:bank.source+4}]).sites.size,0);
    for(const [off,value] of [[312,65],[314,0],[322,65535]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(value,body+off);
        const got=prepare(bad);assert.equal(got.records.has(a),false);
        assert.equal(got.records.has(c),true);
    }
    const vib=0xa00,ext=0xa50,pitch=0xad0,vol=pitch+0x3c,inst=helper+0x40;
    [0x4b04,0x469c,0x6883,0x4461,0x0089,0x6940,0x58cb,0x18c0,0x4770,0x46c0]
        .forEach((v,i)=>h(inst+2*i,v));w(inst+20,0x3fffffff);
    function direct(at,fg,pre,post){
        pre.forEach((v,i)=>h(at-2*pre.length+2*i,v));post.forEach((v,i)=>h(at+4+2*i,v));
        const x=(fg-at-4)>>1;h(at,0xf000|((x>>11)&2047));h(at+2,0xf800|(x&2047));
    }
    direct(vib,helper,[0x7d61,0x465f,0x2900,0xd043,0x0030],
        [0x8902,0x2a00,0xd01a,0x89a3,0x189b,0x2280,0x0212,0x4293,0xdd00,0x0013,0x81a3,
            0x7942,0x4353,0x89e1,0x7982,0x1852]);
    const lit=0xa90,bankPtr=0xa94,litOp=0x4a00|((lit-((ext+8)&~3))/4);
    const pointerOp=0x4a00|((bankPtr-((ext+18)&~3))/4);
    w(lit,65535);w(bankPtr,owner.bankSlot);
    direct(ext,helper,[0x7d61,0x4393,0x75e3,0x2900,0xd014,0x0030],
        [litOp,0x8943,0x3018,0x4293,0xd007,pointerOp,0x3302,0x6810,0x009b,0x18c3,0x685b,0x18c0,0x3014,0x6038]);
    direct(pitch,helper,[0xe7b0,0x0030],
        [0x7e33,0x4681,0x4698,0x075b,0xd546,0x8843,0x0a2d,0x009b,0x435d,0x4b3b,
            0x781b,0x0a2d,0x2b00,0xd103,0x4b39,0x681b]);
    direct(vol,inst,[0x4651,0x0030],[0x464b,0x4641,0x79da,0x4b27,0x7a1b,0x4353,0x7802,0x4353]);
    h(0xe8,20);h(0xea,1);owner.sampleOffsets.forEach((off,i)=>w(0xe8+12+4*i,off));
    b.set([9,11,43],body+317);h(body+320,244);
    const directPlan=prepare(b);
    const quarter=vol+0x38;
    const before=[0xb5f0,0x46c6,0xb500,0x0006,0x000f,0x4698,0x9d06,0x2a00,0xd027,0x7d51,0x0028];
    direct(quarter,helper,before,[0x4643,0x8841,0x79da,0x0028,0x4b19]);
    const newSite=ROM+quarter+6, quarterPlan=prepare(b),read=quarterPlan.updater.sites.get(newSite);
    assert.equal(quarterPlan.updater.sites.size,8);
    assert.ok(read.guard.includes("R[0],R[5],R[2],"));
    assert.match(read.assignment,/^R\[1\]=/);
    for(const [at,op] of [[quarter-14,0x9c06],[quarter-4,0x7d59],[quarter+6,0x8801],[quarter+8,0x789a]]){
        const q=Buffer.from(b);q.writeUInt16LE(op,at);assert.ok(!prepare(q).updater.sites.has(newSite));
    }
    // Keep existing matrix independent of this positive corridor.
    h(quarter+6,0x8801);
    assert.equal(directPlan.updater.samples,20);
    assert.deepEqual([...directPlan.updater.sites.keys()],[ROM+vib+4,ROM+vib+26,ROM+vib+32,
        ROM+ext+6,ROM+ext+24,ROM+pitch+14,ROM+vol+8]);
    for(const [at,n,count] of [[vib+26,0x7903,4],[lit,65534,5],[vol+2,0xf800,6],[pitch+14,0x8803,5],[bankPtr,0x2104,6]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(n,at);assert.equal(prepare(bad).updater.sites.size,count);
    }
    if(!outDir||helper!==0x200)continue;
    api.emit(outDir,quarterPlan);
    fs.writeFileSync(path.join(outDir,"MaxmodSampleProbe.java"),`
package com.gba2apk.game;
class Program {static boolean NO_CARTRIDGE=true;}
class Game {int[] R=new int[16];int body=${ROM+body},table=${table},count=1,samples=20,slot=1;
 int rw(int p){
   if(p==${owner.bankSlot})return ${owner.bankAddress};
   if(p==${owner.bankCountSlot})return count;
   if(p==${owner.bankSlot+4})return samples;
   if(p==0x03003014)return body;
   if(p==0x0300300c)return table;
   throw new AssertionError(p);}
 int rb(int a){if(a!=0x03003115)throw new AssertionError(a);return slot;}}
class MaxmodSampleProbe {
 static void eq(int a,int b){if(a!=b)throw new AssertionError(a+" != "+b);}
 public static void main(String[] args){
   int player=0x03003000,a=${a},c=${c},ret=${dest+frequency+5};Game g=new Game();g.R[14]=ret;
   eq(NativeMaxmodSample.field(g,a,0,player,ret,0),63);
   eq(NativeMaxmodSample.field(g,a,0,player,ret,1),192);
   eq(NativeMaxmodSample.field(g,a,0,player,ret,2),2090);
   eq(NativeMaxmodSample.field(g,c,4,player,ret,2),65535);
   eq(NativeMaxmodSample.field(g,c,0,player,ret,2),-1);
   eq(NativeMaxmodSample.field(g,a+1,0,player,ret,0),-1);
   eq(NativeMaxmodSample.field(g,a,0,player+1,ret,1),-1);
   eq(NativeMaxmodSample.field(g,a,0,player,ret+4,2),-1);
   eq(NativeMaxmodSample.field(g,a,0,player,ret,3),-1);
   g.body+=4;eq(NativeMaxmodSample.field(g,a,0,player,ret,0),-1);g.body-=4;
   g.table+=4;eq(NativeMaxmodSample.field(g,a,0,player,ret,1),-1);g.table-=4;
   g.count=0;eq(NativeMaxmodSample.field(g,a,0,player,ret,2),-1);
   g.count=1;int ch=0x03003100,retDirect=${(ROM+vib+4)|1};g.R[14]=retDirect;
   eq(NativeMaxmodSample.updater(g,a,player,ch,retDirect,3),244);
   eq(NativeMaxmodSample.updater(g,a,player,ch,retDirect,4),9);
   eq(NativeMaxmodSample.updater(g,a,player,ch,retDirect,5),11);
   eq(NativeMaxmodSample.updater(g,a,player,ch,retDirect,6),43);
   eq(NativeMaxmodSample.updater(g,a,player,ch,retDirect,7),18);
   eq(NativeMaxmodSample.updater(g,c,player,ch,retDirect,7),-1);
   g.slot=2;eq(NativeMaxmodSample.updater(g,c,player,ch,retDirect,7),-1);g.slot=1;
   g.samples=18;eq(NativeMaxmodSample.updater(g,a,player,ch,retDirect,7),-1);g.samples=20;
   eq(NativeMaxmodSample.updater(g,a+12,player,ch,retDirect,3),-1);
   eq(NativeMaxmodSample.updater(g,a,player,ch,retDirect+2,3),-1);
   int extRet=${(ROM+ext+4)|1},bank=${owner.bankAddress};g.R[14]=extRet;g.slot=1;
   eq(NativeMaxmodSample.externalOffset(g,bank,bank+8+4*18,player,ch,extRet),0x100+20*18);
   eq(NativeMaxmodSample.externalOffset(g,bank,bank+8+4*20,player,ch,extRet),-1);
   eq(NativeMaxmodSample.externalOffset(g,bank,bank+8+4*18+1,player,ch,extRet),-1);
   eq(NativeMaxmodSample.externalOffset(g,bank,bank+8+4*19,player,ch,extRet),-1);
   eq(NativeMaxmodSample.externalOffset(g,bank+4,bank+8+4*18,player,ch,extRet),-1);
   g.slot=2;eq(NativeMaxmodSample.externalOffset(g,bank,bank+8+4*18,player,ch,extRet),-1);
   g.R[14]=${(ROM+quarter+4)|1};g.slot=2;
   eq(NativeMaxmodSample.updater(g,c,player,ch,g.R[14],2),65535);
   eq(NativeMaxmodSample.updater(g,c,player,ch,g.R[14]+2,2),-1);
   System.out.println("PASS JVM sample frequency/volume/panning only at exact live module slot");
 }
}
`);
}
console.log("PASS two relocated sample return paths, external 12-byte descriptors and negative guards");
