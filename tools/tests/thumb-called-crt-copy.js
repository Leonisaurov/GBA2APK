"use strict";
const assert=require("node:assert/strict");
const {inspect}=require("../thumb-called-crt-copy");
const B=0x08000000;
function fixture(phase){
    const rom=Buffer.alloc(0x400,0xff), loop=B+0x180+phase;
    const h=(p,v)=>rom.writeUInt16LE(v,p-B), w=(p,v)=>rom.writeUInt32LE(v,p-B);
    const incoming=new Map(), exact=(p,...from)=>incoming.set(p,{complete:true,from:new Set(from)});
    const [source,destination,end,remaining,lane]=phase?[5,2,1,6,3]:[1,2,3,4,0];
    const regs={source,destination,end,remaining,lane};
    const data=B+0x300, dst=phase?0x03000080:0x02000080;
    const callers=[B+0x106+phase,B+0x206+phase].map(call=>({call,predecessor:call-8}));
    callers.forEach(({call,predecessor},i)=>{
        const first=call-6, pool=B+0x240+i*16, count=i?0:12;
        h(predecessor,0x46c0);
        for(const [j,[r,v]] of [[source,data],[end,dst+count],[destination,dst]].entries()){
            const p=first+2*j, target=pool+4*j;
            h(p,0x4800|(r<<8)|((target-((p+4)&~3))/4));w(target,v);
            exact(p,j?p-2:predecessor);
        }
        const off=loop-call-4;
        h(call,0xf000|((off>>12)&2047));h(call+2,0xf800|((off>>1)&2047));
        h(call+4,0x2000);exact(call,call-2);exact(call+4,loop+18);
    });
    const ops=[0x1a00|(destination<<6)|(end<<3)|remaining,0x2003|(lane<<8),
        0x1800|(lane<<6)|(remaining<<3)|remaining,0x4380|(lane<<3)|remaining,0xd003,
        0xc800|(source<<8)|(1<<lane),0xc000|(destination<<8)|(1<<lane),0x3804|(remaining<<8),0xd1fb,0x4770];
    ops.forEach((op,i)=>{
        const p=loop+2*i;h(p,op);
        exact(p,...(i===0?callers.map(x=>x.call):i===5?[p-2,loop+16]:i===9?[p-2,loop+8]:[p-2]));
    });
    const queries=[];
    const owns=q=>(queries.push(q),q.start===data&&q.bytes===12&&q.kind==="initialized-data");
    return {rom,h,incoming,queries,callers,loop,args:{loop,callers,registers:regs,incoming,owns}};
}
for(const phase of [0,2]){
    const f=fixture(phase), p=inspect(f.rom,f.args);
    assert.ok(p);assert.equal(p.admission,false);
    assert.deepEqual(p.rows.map(x=>[x.kind,x.iterations,x.link]),[
        ["copy",3,(f.callers[0].call+4)|1],["empty",0,(f.callers[1].call+4)|1]]);
    assert.equal(f.queries.length,1);
    for(const change of [
        f=>f.incoming.get(f.loop+10).from.add(B+0x360),
        f=>f.incoming.get(f.loop).from.delete(f.callers[0].call),
        f=>f.incoming.delete(f.callers[1].call+4),
        f=>f.incoming.set(f.callers[0].call+2,{complete:true,from:new Set()}),
        f=>f.h(f.loop+18,0x4778),
        f=>f.h(f.loop+8,0xd103),
        f=>f.h(f.callers[1].call+2,0xf801),
        f=>{const p=f.callers[0].call+4;f.h(p,0xf000);f.h(p+2,0x2000);},
        f=>{const p=f.callers[0].call+4;f.h(p,0xf000);f.h(p+2,0xf800);f.incoming.set(p+2,{complete:true,from:new Set()});},
        f=>f.args.owns=()=>false]){
        const n=fixture(phase);change(n);assert.equal(inspect(n.rom,n.args),null);
    }
}
console.log("Thumb called CRT: relocated forward/back BL and empty bypass, 20 denials");
