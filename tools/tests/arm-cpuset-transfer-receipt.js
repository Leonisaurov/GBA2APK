"use strict";

const assert=require("node:assert/strict");
const {extract}=require("../arm-cpuset-transfer-receipt");
const {prove}=require("../aot-fragmented-wram-install");
const ROM=0x08000000;
function fixture(variant){
    const rom=Buffer.alloc(0x1200),base=variant?0x03020080:0x020c0400;
    const starts=variant?[0x80004b0,0x8000580]:[0x8000140,0x80001c0];
    const pool=variant?[0x8000460,0x8000670]:[0x8000190,0x800023c];
    const sources=variant?[0x800091c,0x8000844]:[0x8000734,0x80007d4],unit=variant?4:2;
    const owners=sources.map((source,i)=>({id:"part"+i,source,bytes:4,provenance:"attested-immutable-rom-owner"}));
    const set=(at,w)=>rom.writeUInt32LE(w>>>0,at-ROM);
    rom.writeUInt16LE(0x46c0,sources[0]-ROM);rom.writeUInt16LE(0xf000,sources[0]-ROM+2);
    rom.writeUInt16LE(0xf800,sources[1]-ROM);rom.writeUInt16LE(0x4770,sources[1]-ROM+2);
    const destinations=[base,base+4];
    if(variant)destinations[1]+=0x8000; // explicit IWRAM mirror on only one fragment.
    for(let j=0;j<2;j++){
        const order=variant?(j?[2,1,0]:[1,0,2]):(j?[0,2,1]:[0,1,2]);
        const words=[sources[j],destinations[j],unit===4?0x04000001:2];
        for(let k=0;k<3;k++){
            const site=starts[j]+k*4,r=order[k],lit=pool[j]+r*4,delta=lit-site-8;
            set(site,(delta<0?0xe51f0000:0xe59f0000)|(r<<12)|Math.abs(delta));
            set(lit,words[r]);
        }
        set(starts[j]+12,0xef0b0000);
    }
    return {rom,base,starts,sources,pool,owners,unit,set,destinations};
}
for(const variant of [false,true]){
    const f=fixture(variant), receipts=f.starts.map((start,i)=>extract(f.rom,start,f.owners[i]));
    for(let i=0;i<2;i++){
        const r=receipts[i];
        assert.equal(r.status,"extracted-arm-cpuset-copy",JSON.stringify(r));
        assert.equal(r.admission,false);assert.equal(r.unit,f.unit);
        assert.deepEqual(r.effect,{site:f.starts[i]+12,kind:"copy",source:f.sources[i],
            destination:f.destinations[i],bytes:4,owner:"part"+i,provenance:"attested-rom-to-wram-transfer"});
    }
    // CFG, launch and source ownership are independent explicit assumptions
    // of composition; the raw extractor supplies only these two effects.
    const at=0x8000a40, order=variant?[1,0]:[0,1],launchKey=f.base|1;
    const cfg={complete:true,owners:f.owners,roots:[f.starts[order[0]]],
        blocks:[...order.map((j,i)=>({start:f.starts[j],end:receipts[j].end,
            edges:[i===1?at:f.starts[order[1]]],effects:[receipts[j].effect]})),
            {start:at,end:at+2,edges:[],effects:[],launch:{key:launchKey,provenance:"attested-decoded-thumb-launch"}}]};
    const request={at,bytes:8,destination:f.base,launchKey,thumbBl:[{address:f.base+2,target:(f.base+6)|1}]};
    assert.equal(prove(f.rom,cfg,request).status,"composed-image-at-attested-launch");
    cfg.blocks[1].effects=[];assert.equal(prove(f.rom,cfg,request).reason,"incomplete-image-at-launch");
}
const controls=[
    ["argument-producer",(f,a)=>f.set(a,0x159f0048)],
    ["argument-producer",(f,a)=>f.set(a+4,0xe59f0048)],
    ["argument-producer",(f,a)=>f.set(a,0xe59f3048)],
    ["argument-producer",(f,a)=>f.set(a,0xe5bf0048)],
    ["argument-pool",(f,a)=>f.set(a,0xe59f0000)],
    ["argument-pool",(f,a)=>f.set(a,0xe59f0049)],
    ["not-arm-cpuset",(f,a)=>f.set(a+12,0xef0c0000)],
    ["not-arm-cpuset",(f,a)=>f.set(a+12,0x1f0b0000)],
    ["copy-control",f=>f.set(f.pool[0]+8,0x01000002)],
    ["copy-control",f=>f.set(f.pool[0]+8,0x00200002)],
    ["transfer-range",f=>f.set(f.pool[0]+8,0)],
    ["transfer-range",f=>f.set(f.pool[0]+8,130)],
    ["transfer-range",f=>f.set(f.pool[0],f.sources[0]+1)],
    ["transfer-range",f=>f.set(f.pool[0]+4,f.destinations[0]+1)],
    ["destination-wram",f=>f.set(f.pool[0]+4,0x06000000)],
    ["destination-boundary",f=>f.set(f.pool[0]+4,0x0300fffc)],
    ["destination-boundary",f=>f.set(f.pool[0]+4,0x0203fffe)],
    ["source-owner",f=>{f.owners[0].bytes=2;}],
    ["source-owner",f=>{delete f.owners[0].provenance;}],
    ["source-owner",f=>{f.set(f.pool[0],f.pool[0]);f.owners[0].source=f.pool[0];}],
    ["source-owner",(f,a)=>{f.set(f.pool[0],a);f.owners[0].source=a;}],
];
for(const [want,modify] of controls){
    const f=fixture(false),a=f.starts[0];modify(f,a);
    assert.deepEqual(extract(f.rom,a,f.owners[0]),{status:"indeterminate",reason:want,admission:false});
}
console.log("ARM CpuSet receipts: two distinct layouts compose split Thumb BL, missing fragment refuses, "+controls.length+" raw proof denials");
