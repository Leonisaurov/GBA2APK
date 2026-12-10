"use strict";

const assert=require("node:assert/strict");
const {extract}=require("../arm-interleaved-dma3-halfword");
const {fixture,layouts}=require(process.env.GBA_FRAGMENT_HALFWORD_FIXTURE??"./fragmented-wram-live");
const ROM=0x08000000;
let receipts=0,refusals=0;
for(const shape of layouts){
    const {rom,donor}=fixture(shape,"complete");
    // Selected path executes prefix first, or suffix first. These four
    // exact starts follow the original fixture's B/EQ reset route.
    const expectedOrder=[["prefix",0x10],["suffix",0x30],["suffix",0x50],["prefix",0x70]];
    for(const [which,delta] of expectedOrder){
        const entry=ROM+shape.start+delta,source=donor[which],offset=which==="prefix"?0:2;
        const bytes=which==="prefix"?2:10,destination=shape.ram+shape.mirror*(offset?2:1)+offset;
        const owner={id:which,source,bytes,provenance:"attested-immutable-rom-owner"};
        const attestPath=p=>{
            assert.equal(p.entry,entry);assert.equal(p.end,entry+28);assert.equal(p.site,entry+24);
            assert.deepEqual(p.sites,Array.from({length:7},(_,i)=>entry+i*4));
            return {rooted:true,noInteriorEntry:true,dma3Idle:true};
        };
        const attestOwner=q=>{
            assert.deepEqual([q.source,q.bytes,q.path.entry],[source,bytes,entry]);
            return owner;
        };
        const r=extract(rom,entry,{attestPath,attestOwner});
        assert.equal(r.status,"proved-receipt");
        assert.equal(r.admission,false);
        assert.equal(r.count,bytes/2);
        assert.equal(r.canonical,shape.ram+offset);
        assert.deepEqual(r.effect,{kind:"copy",site:entry+24,source,destination,bytes,owner:which,
            provenance:"attested-rom-to-wram-transfer"});
        receipts++;
        const reject=(reason,mutator,options={})=>{
            const altered=Buffer.from(rom);
            mutator?.(altered);
            const got=extract(altered,entry,{attestPath,attestOwner,...options});
            assert.deepEqual(got,{status:"indeterminate",reason,admission:false});
            refusals++;
        };
        const put=(a,i,v)=>a.writeUInt32LE(v>>>0,entry-ROM+i*4);
        const slot=(i,value)=>a=>a.writeUInt32LE(value>>>0,r.path.literals[i].address-ROM);
        reject("root-or-idle-unattested",null,{attestPath:()=>({rooted:true,noInteriorEntry:true})});
        reject("root-or-idle-unattested",null,{attestPath:()=>({rooted:true,dma3Idle:true,noInteriorEntry:false})});
        reject("root-or-idle-unattested",null,{attestPath:()=>({rooted:false,dma3Idle:true,noInteriorEntry:true})});
        reject("mmio-order",a=>{put(a,2,0xe5801004);put(a,4,0xe5801000);});
        reject("mmio-order",a=>put(a,6,0x15801008)); // conditional enable
        reject("mmio-order",a=>put(a,6,0xe5c01008)); // byte write, not packed word
        reject("mmio-order",a=>put(a,4,0xe5802004)); // uses unattested scratch r2
        reject("argument-producer",slot(0,0x040000bc)); // different channel
        reject("mode-or-count",slot(3,0x84000001)); // 32-bit
        reject("mode-or-count",slot(3,0x80000000)); // implicit 64K DMA3 count
        reject("mode-or-count",slot(3,0x80100001)); // destination decrement
        reject("mode-or-count",slot(3,0xc0000001)); // IRQ side effect
        reject("source-range",slot(1,source|1));
        reject("source-range",slot(1,0x02007000));
        reject("source-range",slot(1,entry));
        reject("source-range",slot(1,r.path.literals[0].address));
        reject("destination-range",slot(2,destination|1));
        reject("destination-range",slot(2,0x03007ffc)); // reserved tail
        reject("destination-range",slot(2,0x06000000)); // not WRAM
        if(bytes>2){
            reject("destination-range",slot(2,0x0207fffe)); // mirror wrap inside range
            reject("destination-range",slot(2,0x0300fffa)); // crosses reserved tail via mirror
        }
        reject("owner-unattested-or-overlapping",null,{attestOwner:()=>({...owner,id:""})});
        reject("owner-unattested-or-overlapping",null,{attestOwner:()=>({...owner,bytes:bytes-1})});
        reject("owner-unattested-or-overlapping",null,{attestOwner:()=>({...owner,provenance:"guessed"})});
        reject("owner-unattested-or-overlapping",null,{attestOwner:()=>({
            ...owner,source:entry,bytes:source+bytes-entry
        })});
    }
}
console.log(`Interleaved ARM DMA3 halfword: ${receipts} original receipts, ${refusals} fail-closed controls, no RAM dispatch admission`);
