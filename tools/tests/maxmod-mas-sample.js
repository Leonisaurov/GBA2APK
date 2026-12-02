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
    const owner={bankSlot:0x03002100,bankCountSlot:0x03002108,bankAddress:ROM+0xe8,moduleCount:1,
        modules:[{address:ROM+body,bytes:0x300}]};
    const prepare=(image,banks=[bank])=>api.prepare(image,directory.prepare(image,[owner]),banks);
    const p=prepare(b),a=ROM+body+312,c=ROM+body+324,table=ROM+body+280;
    assert.equal(p.sites.size,3);assert.equal(p.records.size,2);
    assert.deepEqual(p.records.get(a),{body:ROM+body,table,index:0,volume:63,pan:192,frequencyQuarter:2090});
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
    if(!outDir||helper!==0x200)continue;
    api.emit(outDir,p);
    fs.writeFileSync(path.join(outDir,"MaxmodSampleProbe.java"),`
package com.gba2apk.game;
class Program {static boolean NO_CARTRIDGE=true;}
class Game {int[] R=new int[16];int body=${ROM+body},table=${table},count=1;
 int rw(int p){
   if(p==${owner.bankSlot})return ${owner.bankAddress};
   if(p==${owner.bankCountSlot})return count;
   if(p==0x03003014)return body;
   if(p==0x0300300c)return table;
   throw new AssertionError(p);}}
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
   System.out.println("PASS JVM sample frequency/volume/panning only at exact live module slot");
 }
}
`);
}
console.log("PASS two relocated sample return paths, external 12-byte descriptors and negative guards");
