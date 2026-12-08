"use strict";
const assert=require("node:assert/strict");
const {decode,inspect}=require("../arm-literal-footprint");
const {buildLedger}=require("../typed-immutable-rom-ledger");
const B=0x08000000,W=0x02000000;
const types={LDR:0x051f0000,LDRB:0x055f0000,LDRH:0x015f00b0,LDRSB:0x015f00d0,LDRSH:0x015f00f0};
function encode(kind,pc,address,{cond=14,rd=5}={}){
    const d=address-pc-8,m=Math.abs(d),split=kind!=="LDR"&&kind!=="LDRB";
    assert(m<=(split?255:4095));
    return ((cond<<28)|types[kind]|(d>=0?1<<23:0)|(rd<<12)|
        (split?((m&0xf0)<<4)|(m&15):m))>>>0;
}
const matrix=[
    ["LDR",0,0,4,0xc43d81a7],["LDR",1,0,4,0xa7c43d81],
    ["LDR",2,0,4,0x81a7c43d],["LDR",3,0,4,0x3d81a7c4],
    ["LDRB",0,0,1,0xa7],["LDRB",1,1,1,0x81],["LDRB",2,2,1,0x3d],
    ["LDRH",0,0,2,0x81a7],["LDRH",1,0,2,0xa7000081],
    ["LDRH",2,2,2,0xc43d],["LDRH",3,2,2,0x3d0000c4],
    ["LDRSB",1,1,1,0xffffff81],["LDRSB",2,2,1,0x3d],
    ["LDRSH",0,0,2,0xffff81a7],["LDRSH",1,1,1,0xffffff81],
    ["LDRSH",2,2,2,0xffffc43d],["LDRSH",3,3,1,0xffffffc4]
];
let accepts=0,denials=0;
function accept(actual,expected){assert.equal(actual.status,"consistent");assert.equal(actual.value,expected);assert.equal(actual.admission,false);accepts++;}
function deny(actual,expected){assert.equal(actual.status,expected);assert(!Object.hasOwn(actual,"value"));assert.equal(actual.admission,false);denials++;}
for(const [site,pool,mirror,cond] of [[0x100,0x184,1,14],[0x27c,0x200,2,1]]){
    const rom=Buffer.alloc(0x480);
    rom.set([0xa7,0x81,0x3d,0xc4],pool);
    const data={id:"pool",owner:"owner-A",type:"immutable-table",start:B+pool,bytes:4,aliases:[mirror],
        cells:[{address:B+pool,width:4,value:0xc43d81a7}]};
    const competitor={id:"second",owner:"owner-B",type:"immutable-table",start:B+pool,bytes:1,aliases:[mirror],
        cells:[{address:B+mirror*W+pool,width:1,value:0xa7}]};
    for(const [kind,ea,start,width,value] of matrix){
        const pc=B+site;rom.writeUInt32LE(encode(kind,pc,B+pool+ea,{cond}),site);
        const f=decode(rom,pc);
        assert.deepEqual([f.kind,f.condition,f.effective,f.canonicalStart,f.laneWidth,f.displacement],
            [kind,cond,B+pool+ea,B+pool+start,width,pool+ea-site-8]);
        const ledger=(claims=[data],protectedSpans=[])=>buildLedger(rom,{claims,protectedSpans});
        accept(inspect(rom,pc,ledger(),"pool"),value);
        accept(inspect(rom,pc+mirror*W,ledger(),"pool"),value);
        deny(inspect(rom,pc+(3-mirror)*W,ledger(),"pool"),"unattested-mirror");
        const blocked=ledger([data],[{start:B+mirror*W+pool,bytes:1}]);
        if(start===0)deny(inspect(rom,pc,blocked,"pool"),"physical-conflict");
        else accept(inspect(rom,pc,blocked,"pool"),value);
        const split=ledger([data,competitor]);
        if(start===0)deny(inspect(rom,pc+mirror*W,split,"pool"),"physical-conflict");
        else accept(inspect(rom,pc+mirror*W,split,"pool"),value);
    }
    const pc=B+site;
    const good=encode("LDRSH",pc,B+pool+1);
    for(const malformed of [(good|(1<<21)),good&~(1<<24),good&~(1<<22),good&~(1<<20),
        good&~0x60,good|0xf0000000,good|0xf000]){
        rom.writeUInt32LE(malformed>>>0,site);
        deny(inspect(rom,pc,null,"pool"),"unsupported");
    }
    rom.writeUInt32LE(good,site);
    deny(inspect(rom,pc+2,null,"pool"),"unsupported");
    deny(inspect(rom,pc,null,"pool"),"no-attested-ledger");
    deny(inspect(rom,pc,buildLedger(rom,{claims:[data]}),"wrong"),"unknown-owner");
    deny(inspect(rom,pc,{admission:false,inspect:()=>({status:"consistent",address:B+pool+1,value:0x80})},"pool"),"mismatched-original");
    rom.writeUInt32LE(encode("LDRB",pc,pc+3),site);
    deny(inspect(rom,pc,null,"pool"),"instruction-data-overlap");

    // Odd signed loads can read a one-byte claimed interval with its aligned
    // neighbour unclaimed; odd unsigned halfword loads cannot.
    const odd={...data,start:B+pool+1,bytes:1,cells:[{address:B+pool+1,width:1,value:0x81}]};
    rom.writeUInt32LE(encode("LDRSH",pc,B+pool+1),site);
    accept(inspect(rom,pc,buildLedger(rom,{claims:[odd]}),"pool"),0xffffff81);
    rom.writeUInt32LE(encode("LDRH",pc,B+pool+1),site);
    deny(inspect(rom,pc,buildLedger(rom,{claims:[odd]}),"pool"),"outside-owner");
}
console.log(`ARM literal footprints: 2 relocated ARM layouts, ${accepts} verified results and ${denials} refusals`);
