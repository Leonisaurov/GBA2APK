"use strict";
const assert=require("node:assert/strict"),{discover,afterCompact}=require("../script-post-fork-wait");
const ROM=0x08000000;
function fixture(delta,opcode){
    const rom=Buffer.alloc(0x2800),A=x=>ROM+x+delta;
    const H=(p,v)=>rom.writeUInt16LE(v,p-ROM),W=(p,v)=>rom.writeUInt32LE(v,p-ROM),
        B=(p,v)=>rom.writeUInt8(v,p-ROM),seq=(p,a)=>a.forEach((v,i)=>H(p+2*i,v));
    const bl=(p,t)=>{const x=t-p-4;seq(p,[0xf000|((x>>12)&2047),0xf800|((x>>1)&2047)]);};
    const lit=(p,r,slot,v)=>{H(p,0x4800|r<<8|((slot-((p+4)&~3))>>2));W(slot,v);};
    const runner=A(0x180),base=A(0x800),end=base+192,a=A(0x400),half=A(0x600),tick=A(0x500),
        veneer=A(0x700),oldAt=A(0xc00),from=oldAt+6,offset=from+22,timer=0x02001100+delta;
    seq(runner-16,[0x2202,0x7042,0x6041,0x4770]);
    seq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20]);
    bl(runner+106,veneer);H(veneer,0x4708);
    seq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770]);
    seq(a,[0xb510,0x1c04]);bl(a+4,half);lit(a+8,1,a+32,timer);H(a+10,0x8008);
    lit(a+12,1,a+36,tick|1);H(a+14,0x1c20);bl(a+16,runner-16);
    seq(a+20,[0x2001,0xbc10,0xbc02,0x4708]);
    H(tick,0xb500);lit(tick+2,1,tick+32,timer);
    seq(tick+4,[0x8808,0x3801,0x8008,0x0400,0x2800,0xd003,0x2000,0xe002]);
    seq(tick+24,[0x2001,0xbc02,0x4708]);
    W(base+4*opcode,a|1);B(oldAt,opcode);H(oldAt+1,11);
    B(offset,opcode);H(offset+1,52+opcode);
    const fork={offset:from,frontier:offset,base,end,runner,readers:{half},records:[0,5,11,16].map(i=>({offset:from+i,opcode:0,target:0})),children:[{start:A(0xda0),motion:A(0xea0)},{start:A(0xdb0),motion:A(0xeb0)}]};
    const spawn={frontier:from,base,end,runner,records:[{offset:oldAt,opcode,target:a|1,kind:"wait-frames"}],targets:[tick|1]};
    return {rom,H,W,B,a,tick,offset,spawn,fork,opcode,runner,base,half};
}
for(const [d,op] of [[0,17],[0x100,35]]){
    const run=f=>discover(f.rom,{fork:f.fork,spawn:f.spawn});
    const f=fixture(d,op),p=run(f);
    assert.deepEqual(p?.records,[{offset:f.offset,opcode:op,target:f.a|1,kind:"wait-frames",params:[2],operands:[52+op]}]);
    assert.deepEqual(p.targets,[f.a|1,f.tick|1]);assert.equal(p.frontier,f.offset+3);
    const compact={base:p.base,end:p.end,runner:p.runner,parent:p.frontier,continuation:p.frontier+8,
        child:p.frontier+64,cart:p.frontier+120,source:p.frontier+200};
    f.B(compact.continuation,op);f.H(compact.continuation+1,27);
    assert.deepEqual(afterCompact(f.rom,{compact,wait:p}),{offset:compact.continuation,opcode:op,
        target:f.a|1,kind:"wait-frames",params:[2],operands:[27]});
    for(const alt of [{child:compact.continuation},{cart:compact.continuation},{source:compact.continuation},
        {runner:p.runner+2},{base:p.base+4},{continuation:compact.continuation+1}])
        assert.equal(afterCompact(f.rom,{compact:{...compact,...alt},wait:p}),null);
    f.B(compact.continuation,op+1);
    assert.equal(afterCompact(f.rom,{compact,wait:p}),null);
    for(const mutation of [
        x=>x.B(x.offset,op+1),x=>x.B(x.spawn.records[0].offset,op+1),
        x=>x.H(x.tick+4,0x8809),x=>x.H(x.tick+14,0xd004),
        x=>x.W(x.tick+32,0x02002000),x=>x.H(x.a+10,0x8010),
        x=>x.H(x.a+16,0xe000),x=>x.H(x.runner-16,0x2201),
        x=>x.H(x.half+10,0x7810),x=>x.fork.frontier++,
        x=>x.spawn.frontier++,x=>x.fork.children.pop(),
        x=>x.spawn.targets.length=0,x=>x.W(x.base+4*op,x.a+1+2),
    ]){
        const x=fixture(d,op);mutation(x);assert.equal(run(x),null);
    }
}
console.log("post-fork native timer: two relocated roles and 28 denials");
