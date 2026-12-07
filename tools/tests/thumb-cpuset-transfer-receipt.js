"use strict";
const assert=require("node:assert/strict");
const {extract}=require("../thumb-cpuset-transfer-receipt");
const {prove}=require("../aot-fragmented-wram-install");
const ROM=0x08000000;
function fixture(layout){
    const rom=Buffer.alloc(0x1200),base=layout?0x030100a0:0x020804a0;
    const starts=(layout?[0x42e,0x570]:[0x142,0x264]).map(x=>x+ROM);
    const pools=(layout?[0x58c,0x710]:[0x204,0x3c8]).map(x=>x+ROM);
    const sources=(layout?[0x900,0x884]:[0x82c,0x98c]).map(x=>x+ROM);
    const owners=sources.map((source,i)=>({id:"part"+i,source,bytes:4,provenance:"attested-immutable-rom-owner"}));
    const destinations=[base,base+4+(layout?0x8000:0x40000)];
    const h=(p,n)=>rom.writeUInt16LE(n,p-ROM),w=(p,n)=>rom.writeUInt32LE(n>>>0,p-ROM);
    h(sources[0],0x46c0);h(sources[0]+2,0xf000);h(sources[1],0xf800);h(sources[1]+2,0x4770);
    function literal(at,r,word){
        const delta=word-((at+4)&~3);
        assert(delta>=0&&delta%4===0&&delta/4<=255);
        h(at,0x4800|(r<<8)|delta/4);
    }
    for(let i=0;i<2;i++){
        const order=layout?(i?[2,0,1]:[1,2,0]):(i?[0,2,1]:[2,1,0]);
        for(const [index,r] of order.entries()){
            const at=starts[i]+2*index;
            if(!layout&&r===2)h(at,0x2202);else literal(at,r,pools[i]+4*r);
        }
        h(starts[i]+6,0xdf0b);
        [sources[i],destinations[i],layout?0x04000001:2].forEach((value,r)=>w(pools[i]+4*r,value));
    }
    return {rom,base,starts,pools,sources,owners,destinations,h,w,literal};
}
for(const layout of [0,1]){
    const f=fixture(layout),receipts=f.starts.map((s,i)=>extract(f.rom,s,f.owners[i]));
    for(const [i,r] of receipts.entries()){
        assert.equal(r.status,"extracted-thumb-cpuset-copy",JSON.stringify(r));
        assert.equal(r.admission,false);
        assert.equal(r.end,f.starts[i]+8);
        assert.equal(r.unit,layout?4:2);
        assert.equal(r.pools.length,layout?3:2);
        assert.deepEqual(r.effect,{site:f.starts[i]+6,kind:"copy",source:f.sources[i],
            destination:f.destinations[i],bytes:4,owner:"part"+i,provenance:"attested-rom-to-wram-transfer"});
    }
    const at=ROM+0xb30,order=layout?[1,0]:[0,1],launchKey=f.base|1;
    const cfg={complete:true,owners:f.owners,roots:[f.starts[order[0]]],blocks:[
        ...order.map((i,j)=>({start:f.starts[i],end:receipts[i].end,edges:[j===0?f.starts[order[1]]:at],effects:[receipts[i].effect]})),
        {start:at,end:at+2,edges:[],effects:[],launch:{key:launchKey,provenance:"attested-decoded-thumb-launch"}}
    ]};
    const request={at,bytes:8,destination:f.base,launchKey,thumbBl:[{address:f.base+2,target:(f.base+6)|1}]};
    assert.equal(prove(f.rom,cfg,request).status,"composed-image-at-attested-launch");
    cfg.blocks[0].effects=[];
    assert.equal(prove(f.rom,cfg,request).reason,"incomplete-image-at-launch");
}
const controls=[
    ["argument-producer",(f,a)=>f.h(a,0x46c0)],
    ["argument-producer",(f,a)=>f.h(a,0x2302)],
    ["argument-producer",(f,a)=>f.h(a,0x2002)],
    ["argument-producer",(f,a)=>f.h(a+2,0x2204)],
    ["argument-producer",(f,a)=>f.h(a,0xe001)],
    ["argument-pool",(f,a)=>f.h(a,0x4a00)],
    ["argument-pool",(f,a)=>f.literal(a+4,0,f.pools[0]+4)],
    ["not-thumb-cpuset",(f,a)=>f.h(a+6,0xdf0c)],
    ["not-thumb-cpuset",(f,a)=>f.h(a+6,0x4770)],
    ["copy-control",(f,a)=>{f.literal(a,2,f.pools[0]+8);f.w(f.pools[0]+8,0x01000002);}],
    ["copy-control",(f,a)=>{f.literal(a,2,f.pools[0]+8);f.w(f.pools[0]+8,0x08000002);}],
    ["transfer-range",(f,a)=>f.h(a,0x2200)],
    ["transfer-range",(f,a)=>f.h(a,0x2281)],
    ["transfer-range",f=>f.w(f.pools[0],f.sources[0]+1)],
    ["transfer-range",f=>f.w(f.pools[0]+4,f.destinations[0]+1)],
    ["transfer-range",f=>f.w(f.pools[0],0x0a000000)],
    ["destination-wram",f=>f.w(f.pools[0]+4,0x06000000)],
    ["destination-boundary",f=>f.w(f.pools[0]+4,0x0300fffc)],
    ["destination-boundary",f=>f.w(f.pools[0]+4,0x0203fffe)],
    ["source-owner",f=>{f.owners[0].bytes=2;}],
    ["source-owner",f=>{delete f.owners[0].provenance;}],
    ["source-owner",f=>{f.owners[0].source=f.pools[0];f.w(f.pools[0],f.pools[0]);}],
    ["source-owner",(f,a)=>{f.owners[0].source=a;f.w(f.pools[0],a);}]
];
for(const [reason,mutate] of controls){
    const f=fixture(0),s=f.starts[0];mutate(f,s);
    assert.deepEqual(extract(f.rom,s,f.owners[0]),{status:"indeterminate",reason,admission:false});
}
const {rom,starts,owners}=fixture(0);
assert.equal(extract(rom,starts[0]|1,owners[0]).reason,"input");
assert.equal(extract(rom.subarray(0,starts[0]-ROM+7),starts[0],owners[0]).reason,"producer-range");
assert.equal(extract(rom.subarray(0,starts[0]-ROM+8),starts[0],owners[0]).reason,"argument-pool");
console.log("Thumb CpuSet receipts: two layouts compose split Thumb BL, missing fragment refuses, "+(controls.length+3)+" raw proof denials");
