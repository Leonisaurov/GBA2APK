"use strict";

const assert=require("node:assert/strict"),{prepare}=require("../script-records");
const ROM=0x08000000;

// Original small Thumb script engines. Tables differ in opcode numbering,
// native entry wiring and script payload, not merely in launch order.
function fixture(reverse,mode,which=[0,1,2]){
    const rom=Buffer.alloc(0x1a00),h=(p,v)=>rom.writeUInt16LE(v,p),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const seq=(p,...ops)=>ops.forEach((op,i)=>h(p+2*i,op));
    const bl=(p,target)=>{const delta=target-p-4;seq(p,0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047));};
    const lit=(p,r,literal,value)=>{h(p,0x4800|(r<<8)|((literal-((p+4)&~3))/4));w(literal,value);};
    const launches=[0x200,0x280,0x300],records=[];
    const engine=i=>{
        const start=0x400+0x400*i;
        return {init:start,start:start+0x30,runner:start+0x50,half:start+0xe0,
            bit:start+0x100,bitCell:start+0x180,stop:start+0x1c0,veneer:start+0x1cc,
            set:start+0x1e0,end:start+0x210};
    };
    const engines=[0,1,2].map(engine);
    for(const x of engines){
        seq(x.init,0xb500,0x1c03,0x2000,0x7058,0x6098,0x7018,0x6058,0x65d9,0x661a);
        seq(x.start,0x6081,0x2101,0x7041,0x2001,0x4770);
        seq(x.runner,0xb510,0x1c04,0x7860,0x2801,0xd019);
        seq(x.runner+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
        bl(x.runner+106,x.veneer);seq(x.veneer,0x4708);
        seq(x.half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
        seq(x.bit,0xb510,0x0400,0x0c04,0x1c20);bl(x.bit+8,x.bitCell);seq(x.bitCell,0x4770);
        seq(x.bit+12,0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,
            0x7011,0x2000,0xbc10,0xbc02,0x4708);
        seq(x.stop,0x2100,0x7041,0x6081,0x4770);
        seq(x.set,0xb500);bl(x.set+10,x.bit);seq(x.set+6,0x0400,0x0c00);
        seq(x.set+14,0x2000,0xbc02,0x4708);
        seq(x.end,0xb500);bl(x.end+2,x.stop);seq(x.end+6,0x2000,0xbc02,0x4708);
    }
    for(const i of which){
        const launcher=launches[reverse&&i<2?1-i:i],pool=launcher+64,caller=launcher+0x50,
            table=0x1300+i*0x100,source=0x1600+i*0x40,ctx=0x02001000+i*0x100,
            native=engines[i],runtime=mode==="both"&&i===1?engines[0]:native,
            half=mode!=="disjoint"&&i===1?engines[0].half:native.half,
            bitOp=6+i*3,endOp=30-i;
        bl(native.set+2,half);
        seq(launcher,0xb530,0x1c05);
        lit(launcher+4,4,pool,ctx);lit(launcher+6,1,pool+4,ROM+table);
        lit(launcher+8,2,pool+8,ROM+table+32*4);
        seq(launcher+10,0x1c20);bl(launcher+12,runtime.init);
        seq(launcher+16,0x1c20,0x1c29);bl(launcher+20,runtime.start);
        lit(launcher+24,0,pool+12,ctx);bl(launcher+26,runtime.runner);
        seq(launcher+30,0x0600,0x0e00,0x2801,0xd0f8,0xbc30,0xbc01,0x4700);
        lit(caller,0,caller+12,ROM+source);bl(caller+2,launcher);
        w(table+4*bitOp,ROM+native.set+1);w(table+4*endOp,ROM+native.end+1);
        rom.set([bitOp,16+i,1,bitOp,0x40+i,2,endOp,0xff],source);
        records.push({stream:ROM+source,sites:[ROM+runtime.runner+84,ROM+half+4,ROM+half+10,ROM+runtime.runner+102],
            seeds:[ROM+native.set+1,ROM+native.end+1],frontier:ROM+source+7});
    }
    return {records,prepared:prepare(rom)};
}
function owned(report,r){
    assert(report.plans.some(p=>p.streams.get(r.stream)?.length===3),"lost independent script");
    assert(report.plans.every(p=>!p.bytes.has(r.frontier)),"materialized beyond owned terminator");
    for(const site of r.sites)assert(report.sites.has(site),"lost independent lowering");
    for(const seed of r.seeds)assert(report.targets.has(seed),"lost independent handler seed");
}
function raw(report,r){
    for(const site of r.sites)assert(!report.sites.has(site),"ambiguous opt-in substitution");
    for(const seed of r.seeds)assert(!report.targets.has(seed),"ambiguous handler seed");
}
for(const reversed of [false,true]){
    for(const mode of ["both","half-only"]){
        // Each model alone is independently admissible. Seeing both is
        // where a runtime-blind one-site publication must fail closed.
        for(const i of [0,1]){
            const {prepared,records}=fixture(reversed,mode,[i]);owned(prepared,records[0]);
        }
        const pair=fixture(reversed,mode);
        raw(pair.prepared,pair.records[0]);raw(pair.prepared,pair.records[1]);
        owned(pair.prepared,pair.records[2]);
    }
    const disjoint=fixture(reversed,"disjoint");
    for(const r of disjoint.records)owned(disjoint.prepared,r);
}
console.log("PASS both launcher orders: reject shared runner/halfword reader and halfword-only collisions; keep disjoint scripts");
