"use strict";
const assert=require("node:assert/strict");
const {extract}=require("../arm-dma3-transfer-receipt");
const {prove}=require("../aot-fragmented-wram-install");
const ROM=0x08000000,SAD=0x040000d4,DAD=SAD+4,CNT=SAD+8;
function fixture(second){
    const rom=Buffer.alloc(0x1200),base=second?0x03028080:0x02040400;
    const starts=second?[ROM+0x4b0,ROM+0x580]:[ROM+0x140,ROM+0x240];
    const pools=second?[ROM+0x460,ROM+0x670]:[ROM+0x190,ROM+0x29c];
    const sources=second?[ROM+0x91c,ROM+0x844]:[ROM+0x734,ROM+0x7d4],unit=second?4:2;
    const owners=sources.map((source,i)=>({id:"part"+i,source,bytes:4,provenance:"attested-immutable-rom-owner"}));
    const set=(at,w)=>rom.writeUInt32LE(w>>>0,at-ROM),get=at=>rom.readUInt32LE(at-ROM);
    rom.writeUInt16LE(0x46c0,sources[0]-ROM);rom.writeUInt16LE(0xf000,sources[0]-ROM+2);
    rom.writeUInt16LE(0xf800,sources[1]-ROM);rom.writeUInt16LE(0x4770,sources[1]-ROM+2);
    const destinations=[base,base+4+(second?0x8000:0)];
    for(let j=0;j<2;j++){
        const regs=second?[8,3,7,1,9]:[4,0,6,2,10];
        const order=second?(j?[2,1,3,0]:[1,3,0,2]):(j?[2,0,3,1]:[0,1,2,3]);
        const mmio=second?CNT:0x04000000;
        const values=[mmio,sources[j],destinations[j],unit===4?0x84000001:0x80000002];
        for(let i=0;i<4;i++){
            const site=starts[j]+4*i,k=order[i],at=pools[j]+4*k,delta=at-site-8;
            set(site,(delta<0?0xe51f0000:0xe59f0000)|(regs[k]<<12)|Math.abs(delta));
            set(at,values[k]);
        }
        const store=(target,reg)=>{
            const delta=target-mmio;
            return (delta<0?0xe5000000:0xe5800000)|(regs[0]<<16)|(reg<<12)|Math.abs(delta);
        };
        set(starts[j]+16,0xe3a00000|(regs[4]<<12));
        set(starts[j]+20,store(CNT,regs[4]));
        set(starts[j]+24,second?store(DAD,regs[2]):store(SAD,regs[1]));
        set(starts[j]+28,second?store(SAD,regs[1]):store(DAD,regs[2]));
        set(starts[j]+32,store(CNT,regs[3]));
    }
    return {rom,base,starts,pools,sources,owners,unit,set,get,destinations};
}
for(const second of [false,true]){
    const f=fixture(second),receipts=f.starts.map((start,i)=>extract(f.rom,start,f.owners[i]));
    for(let i=0;i<2;i++){
        const r=receipts[i];
        assert.equal(r.status,"extracted-arm-dma3-copy",JSON.stringify(r));
        assert.equal(r.admission,false);assert.equal(r.unit,f.unit);
        assert.deepEqual(r.effect,{site:f.starts[i]+32,kind:"copy",source:f.sources[i],
            destination:f.destinations[i],bytes:4,owner:"part"+i,provenance:"attested-rom-to-wram-transfer"});
    }
    const at=ROM+0xa40,order=second?[1,0]:[0,1],launchKey=f.base|1;
    const cfg={complete:true,owners:f.owners,roots:[f.starts[order[0]]],
        blocks:[...order.map((j,i)=>({start:f.starts[j],end:receipts[j].end,
            edges:[i?at:f.starts[order[1]]],effects:[receipts[j].effect]})),
            {start:at,end:at+2,edges:[],effects:[],launch:{key:launchKey,provenance:"attested-decoded-thumb-launch"}}]};
    const request={at,bytes:8,destination:f.base,launchKey,thumbBl:[{address:f.base+2,target:(f.base+6)|1}]};
    assert.equal(prove(f.rom,cfg,request).status,"composed-image-at-attested-launch");
    cfg.blocks[1].effects=[];assert.equal(prove(f.rom,cfg,request).reason,"incomplete-image-at-launch");
}
const cases=[
    ["argument-producer",(f,a)=>f.set(a,f.get(a)&0x0fffffff)],
    ["argument-producer",(f,a)=>f.set(a+4,f.get(a))],
    ["argument-pool",(f,a)=>f.set(a,f.get(a)|1)],
    ["argument-pool",(f,a)=>f.set(a,0xe59f4000)],
    ["disable-producer",(f,a)=>f.set(a+16,f.get(a+16)|1)],
    ["disable-producer",(f,a)=>f.set(a+16,0xe3a04000)],
    ["mmio-store",(f,a)=>f.set(a+20,f.get(a+20)|0x00400000)],
    ["mmio-store",(f,a)=>f.set(a+32,f.get(a+32)&0x0fffffff)],
    ["mmio-store",(f,a)=>f.set(a+32,f.get(a+32)|0x00200000)],
    ["mmio-address",f=>f.set(f.pools[0],0x04000400)],
    ["mmio-order",f=>f.set(f.pools[0],0x04000004)],
    ["mmio-order",(f,a)=>f.set(a+20,f.get(a+32))],
    ["mmio-order",(f,a)=>f.set(a+28,f.get(a+24))],
    ["mmio-order",(f,a)=>f.set(a+32,f.get(a+20)^4)],
    ...[0x02000000,0x40000000,0x10000000,0x00200000,0x00800000,0x08000000,0x00010000]
        .map(bit=>["copy-control",f=>f.set(f.pools[0]+12,0x80000002|bit)]),
    ["transfer-range",f=>f.set(f.pools[0]+12,0x80000000)],
    ["transfer-range",f=>f.set(f.pools[0]+12,0x80000001)],
    ["transfer-range",f=>f.set(f.pools[0]+12,0x84000041)],
    ["transfer-range",f=>f.set(f.pools[0]+4,f.sources[0]+2)],
    ["transfer-range",f=>f.set(f.pools[0]+4,f.sources[0]+0x02000000)],
    ["transfer-range",f=>f.set(f.pools[0]+4,0x0d000000)],
    ["destination-wram",f=>f.set(f.pools[0]+8,0x06000000)],
    ["destination-boundary",f=>f.set(f.pools[0]+8,0x0300fffc)],
    ["destination-boundary",f=>{f.set(f.pools[0]+8,0x0207fffc);f.set(f.pools[0]+12,0x84000002);f.owners[0].bytes=8;}],
    ["source-owner",f=>{f.owners[0].bytes=2;}],
    ["source-owner",f=>{delete f.owners[0].provenance;}],
    ["source-owner",f=>{f.set(f.pools[0]+4,f.pools[0]);f.owners[0].source=f.pools[0];}],
    ["source-owner",(f,a)=>{f.set(f.pools[0]+4,a);f.owners[0].source=a;}]
];
for(const [reason,mutate] of cases){
    const f=fixture(false),a=f.starts[0];mutate(f,a);
    assert.deepEqual(extract(f.rom,a,f.owners[0]),{status:"indeterminate",reason,admission:false},reason);
}
console.log("ARM DMA3 receipt: two independent layouts prove fragmented Thumb BL; "+cases.length+" denials");
