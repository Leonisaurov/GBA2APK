"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),players=require("../audio-player-descriptors"),
    catalog=require("../song-catalog"),api=require("../mp2k-driver-lowering"),ROM=0x08000000;
const dir=process.argv[2];
for(const [id,fn,track] of [[0,0x1d00,0x2114],[1,0x1f20,0x2252]]){
    const b=fs.readFileSync(`${dir}/song-catalog-${id}.gba`),h=(p,v)=>b.writeUInt16LE(v,p),
        w=(p,v)=>b.writeUInt32LE(v>>>0,p),seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,d)=>{const x=d-p-4;seq(p,[0xf000|((x>>12)&2047),0xf800|((x>>1)&2047)]);};
    const inspect=x=>api.prepare(x,catalog.prepare(x,players.prepare(x).plans).plans);
    const plan=catalog.prepare(b,players.prepare(b).plans).plans[0],
        header=[...plan.headers.values()].find(p=>p.streams.length>0).addr-ROM,entry=ROM+fn;
    w(header+8,ROM+track);
    Buffer.from([0xd1,57+id,88,0x81,59+id,0x83,0xb1]).copy(b,track);
    seq(fn,[0x6c2a,0x7811,0x2980,0xd201,0x79e9,0xe004,0x3201,0x642a,
        0x29bd,0xd300,0x71e9,0x29cf,0xd308,0x4640,0x6b83,0x1c08,0x38cf,0x1c39,0x1c2a,0,0,
        0xe015,0x29b0,0xd90e,0x1c08,0x38b1,0x72b8,0x4643,0x6b5b,0x0080,0x581b,0x1c38,0x1c29,0,0,
        0x7828,0x2800,0xd033,0xe004,0xe7fe]);
    const thunk=fn+0xf0,clock=fn+0x150,clockPool=fn+0x130;
    const durations=Array.from({length:25},(_,i)=>i).concat([28,30,32,36,40,42,44,48,52,54,56,
        60,64,66,68,72,76,78,80,84,88,90,92,96]);
    b.set(durations,clock);
    seq(fn+78,[0x4800|((clockPool-((fn+82)&~3))/4),0x3980,0x1809,0x7808,0x7068,0x7868,0x2800,0xe7fe]);
    w(clockPool,ROM+clock);
    h(thunk,0x4718);bl(fn+38,thunk);bl(fn+66,thunk);
    w(0x208,entry+1);
    const good=inspect(b);
    assert.equal(good.sites.size,2);assert.equal(good.sites.get(entry+2),"R[1]=NativeMp2kTrack.read0(g,R[2]+0,1);");
    assert.equal(good.accepted,good.roots);
    for(const m of [x=>x.writeUInt16LE(0x6811,fn+2),x=>x.writeUInt16LE(0x4708,thunk),
                    x=>x.writeUInt16LE(0x297f,fn+4)]){
        const x=Buffer.from(b);m(x);assert.equal(inspect(x).sites.size,0);
    }
    const badClock=Buffer.from(b);badClock[clock+48]=95;
    assert.equal(inspect(badClock).sites.has(entry+84),false);
    const bad=Buffer.from(b);bad[track]=0xb7;assert.equal(inspect(bad).accepted,good.accepted-1);
    const wrongRoot=Buffer.from(b),other=[...plan.headers.values()]
        .find(row=>row.addr!==ROM+header&&row.streams.length>0);
    // Both track roots decode by themselves. The second begins on an
    // operand of the first; neither contribution belongs in Java.
    wrongRoot.set([0xba,0xb1,0xb1],track);
    wrongRoot.writeUInt32LE(ROM+track+1,other.addr-ROM+8);
    const conflict=inspect(wrongRoot);
    assert.equal(conflict.conflicts,1);
    assert.equal(conflict.accepted,good.accepted-2);
    for(const bank of conflict.banks.values())for(let i=0;i<3;i++)
        assert.equal(bank.bytes.has(ROM+track+i),false);
    const survivors=[...conflict.banks.values()].flatMap(v=>[...v.bytes])
        .filter(([address,entry])=>address>=ROM&&entry.value===0xb1&&(entry.role&1));
    assert.ok(survivors.length>0);
    fs.writeFileSync(`${dir}/mp2k-driver-${id+2}.gba`,wrongRoot);
    fs.writeFileSync(`${dir}/mp2k-driver-${id+2}.expect`,[ROM+track,survivors[0][0],survivors[0][1].value].join(" ")+"\n");
    const baseFixture=Buffer.from(b);
    const ext=fn+0x200,extTable=fn+0x220,run=[fn+0x260,fn+0x270,fn+0x290],pool=fn+0x23c;
    seq(ext,[0xb500,0x6c0a,0x7813,0x3201,0x640a,0x4a00|((pool-((ext+14)&~3))/4),
        0x009b,0x189b,0x681a,0,0,0xbc01,0x4700]);
    w(pool,ROM+extTable);run.forEach((t,i)=>w(extTable+4*i,ROM+t+1));
    h(fn+0x250,0x4710);bl(ext+18,fn+0x250);
    seq(run[0],[0x6c08,0x7802,0x778a,0x3001,0x6408,0x4770]);
    seq(run[1],[0x6c08,0x7802,0x1c08,0x3024,0x7002,0x6c08,0x3001,0x6408,0x4770]);
    seq(run[2],[0x6c08,0x7800,0x1c0a,0x322d,0x7010,0x6c08,0x3001,0x6408,0x4770]);
    const sound=inspect(b);
    for(let j=0;j<run.length;j++)assert.equal(sound.sites.get(ROM+run[j]+2),
        `R[${j===2?0:2}]=NativeMp2kTrack.read0(g,R[0]+0,2);`);
    const wrongCursor=Buffer.from(b);wrongCursor.writeUInt16LE(0x3002,run[0]+6);
    assert.equal(inspect(wrongCursor).sites.has(ROM+run[0]+2),false);
    fs.writeFileSync(`${dir}/mp2k-driver-${id}.gba`,baseFixture);
    fs.writeFileSync(`${dir}/mp2k-driver-${id}.expect`,[entry,ROM+track,57+id,59+id,ROM+clock].join(" ")+"\n");
}
console.log("PASS two MP2K engine proofs, bounded score roots, exact clock, colliding track roots and 10 rejecting mutations");
