"use strict";
const assert=require("node:assert/strict");
const {inspect}=require(process.env.GBA_CRT_PROOF || "../thumb-called-crt-copy");
const {makeGuard}=require("../thumb-called-crt-guard");
const B=0x08000000;
function fixture(phase){
    const rom=Buffer.alloc(0x400,0xff), loop=B+0x180+phase;
    const h=(p,v)=>rom.writeUInt16LE(v,p-B), w=(p,v)=>rom.writeUInt32LE(v,p-B);
    const incoming=new Map(), exact=(p,...from)=>incoming.set(p,{complete:true,from:new Set(from)});
    const [source,destination,end,remaining,lane]=phase?[5,2,1,6,3]:[1,2,3,4,0];
    const regs={source,destination,end,remaining,lane};
    const data=B+0x300, dst=phase?0x03000080:0x02000080;
    const callers=[B+0x106+phase,B+0x206+phase,B+0x126+phase].map(call=>({call,predecessor:call-8}));
    callers.forEach(({call,predecessor},i)=>{
        const first=call-6, pool=B+0x240+i*16, count=[12,20,0][i], src=i===2?0xdead0000:data+i*0x20, targetDst=i===2?0xff000000:dst+i*0x40;
        h(predecessor,0x46c0);
        for(const [j,[r,v]] of [[source,src],[end,targetDst+count],[destination,targetDst]].entries()){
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
    const owns=q=>(queries.push(q),((q.start===data&&q.bytes===12)||(q.start===data+0x20&&q.bytes===20))&&q.kind==="initialized-data");
    return {rom,h,incoming,queries,callers,loop,args:{loop,callers,registers:regs,incoming,owns}};
}
let accepted=0, rejected=0;
for (const phase of [0,2]) {
    const f=fixture(phase), proof=inspect(f.rom,f.args), guard=makeGuard(proof);
    assert.ok(guard);
    assert.equal(f.queries.length,2);
    const [a,b,z]=proof.rows;
    for (const row of [a,b]) for(let offset=0;offset<row.bytes;offset+=4) {
        for(const stage of ["load","store"]) {
            const live={pc:proof[stage],lr:row.link,cpsr:0x8000003f,
                source:row.source+offset+(stage==="store"?4:0),
                destination:row.destination+offset,remaining:row.bytes-offset};
            assert.equal(guard(live)?.kind,stage);
            assert.equal(guard(live)?.offset,offset);
            assert.equal(guard(live)?.row.link,row.link);
            accepted++;
            for (const mutation of [
                {lr:(row===a?b:a).link},{lr:row.continuation},{lr:z.link},
                {cpsr:0x1f},{cpsr:-1},{cpsr:0x100000020},
                {source:live.source+2},{source:live.source+0x02000000},
                {destination:live.destination+2},
                {destination:live.destination+(phase?0x8000:0x40000)},
                {remaining:live.remaining-2},{remaining:0},
                {remaining:live.remaining+4},{remaining:row.bytes+4},
                {pc:proof.retired},{pc:live.pc|1},
                {pc:proof[stage==="load"?"store":"load"]},
                {lr:row.link+0x100000000},
                {source:live.source+0x100000000},
            ]) {
                assert.equal(guard({...live,...mutation}),null);
                rejected++;
            }
        }
    }

    // Every field can appear in the proof while the combined tuple is false.
    const cross={pc:proof.load,lr:a.link,cpsr:0x3f,source:b.source,
        destination:b.destination,remaining:b.bytes};
    assert.equal(guard(cross),null);
    rejected++;
    const zero={pc:proof.retired,lr:z.link,cpsr:0x3f,source:z.source,
        destination:z.destination,remaining:0};
    assert.equal(guard(zero)?.kind,"empty");
    accepted++;
    for(const mutation of [{pc:proof.load},{pc:proof.store},{remaining:4},
        {source:a.source},{destination:a.destination},{cpsr:0x1f},{lr:a.link}]){
        assert.equal(guard({...zero,...mutation}),null);
        rejected++;
    }
    for(const mutation of [{link:a.link},{source:0x0a000000},{source:0x09fffffc},
        {destination:0x03007ff8},{destination:0x0203fffc},
        {iterations:0},{bytes:0},{kind:"empty"},{link:b.continuation}]){
        assert.equal(makeGuard({...proof,rows:[a,{...b,...mutation},z]}),null);
        rejected++;
    }
    const mutable={...proof,rows:proof.rows.map(row=>({...row}))};
    const snapshot=makeGuard(mutable);
    mutable.rows[2].source=0;
    assert.equal(snapshot(zero)?.kind,"empty");
    assert.equal(snapshot({...zero,source:0}),null);
    accepted++;
    rejected++;
}
console.log(`Thumb called CRT live tuple: ${accepted} accepts and ${rejected} denials across two original-byte layouts`);
