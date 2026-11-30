"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../audio-player-descriptors");
const [dir]=process.argv.slice(2),BASE=0x08000000;
for(const [id,consumer,open,table,count,region] of [
    [0,0x282,0x420,0x640,2,0x02000000],[1,0x350,0x490,0x720,5,0x03000000]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const ops=(p,s)=>s.split(" ").forEach((v,i)=>h(p+2*i,parseInt(v,16)));
    const lit=(p,reg,pool,v)=>{h(p,0x4800|(reg<<8)|((pool-((p+4)&~3))/4));w(pool,v);};
    const bl=(p,to)=>{
        const rel=to-p-4;
        h(p,0xf000|((rel>>12)&2047));h(p+2,0xf800|((rel>>1)&2047));
    };
    const initState=region+0x100,initPtr=region+0x80,workspace=region+0x600,token=0x31c2;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,BASE+0x221);
    lit(0x220,2,0x238,BASE+consumer+1);h(0x222,0x4710);
    const l=(consumer+0x50)&~3;
    ops(consumer,"0000 0400 0c00 2800 d00f 0000 1c05 6834 6871 7a32 1c20 0000 0000 8970 72e0 0000 61a0 360c 3d01 2d00 d1f1 274c e7fe");
    lit(consumer,0,l,count);lit(consumer+0x0a,6,l+4,BASE+table);lit(consumer+0x1e,0,l+8,workspace);
    bl(consumer+0x16,open);
    ops(open,"b5f0 1c07 1c0e 0612 0e14 2c00 d02a 2c10 d900 2410 0000 6805 6829 0000 4281 d121 1c48 6028 1c38 0000 0000 62fe 723c 2080 0600 6078 2c00 d007 2100 7031 1e60 0600 0e04 3650 2c00 d1f8 6a28 2800 d004 63b8 6a68 63f8 2000 6228 626f 0000 6228 0000 6028 6378 bcf0 bc01 4700");
    h(open+0x72,0x4770);bl(open+0x26,open+0x72);
    lit(open+0x14,0,open+0x80,initPtr);
    lit(open+0x1a,0,open+0x84,token);
    lit(open+0x5a,0,open+0x88,0);
    lit(open+0x5e,0,open+0x8c,token);
    const rows=Array.from({length:count},(_,i)=>({
        player:region+0x1000+128*i,track:region+0x2000+384*i,number:1+(i%4),priority:12+2*i
    }));
    rows.forEach((row,i)=>{
        w(table+12*i,row.player);w(table+12*i+4,row.track);w(table+12*i+8,(row.priority<<16)|row.number);
    });
    const plan={read:BASE+consumer+14,base:BASE+table,workspace,rows};
    assert.deepEqual(api.prepare(b).plans,[plan]);
    for(const mutate of [
        x=>x.writeUInt16LE(0xd1f0,consumer+0x28), x=>x.writeUInt16LE(0x3670,open+0x42),
        x=>x.writeUInt16LE(0xbc70,open+0x64), x=>x.writeUInt32LE(33,l),
        x=>x.writeUInt32LE(BASE+table+2,l+4),x=>x.writeUInt32LE(rows[0].player,l+8),
        x=>x.writeUInt32LE(0x04000000,table),x=>x.writeUInt32LE(rows[0].player,table+4),
        x=>x.writeUInt32LE(rows[0].track,table+16),x=>x.writeUInt32LE(17,table+8),
        x=>x.writeUInt8(1,table+9),x=>x.writeUInt16LE(0x100,table+10)
    ]){
        const bad=Buffer.from(b);mutate(bad);assert.deepEqual(api.prepare(bad).plans,[]);
    }
    fs.writeFileSync(`${dir}/audio-player-${id}.gba`,b);
    fs.writeFileSync(`${dir}/audio-player-${id}.expect`,[initPtr,initState,token,workspace,BASE+table,count,
        ...rows.flatMap(r=>[r.player,r.track,r.number,r.priority])].join(" ")+"\n");
}
console.log("PASS two audio descriptor groups and 24 rejecting mutations");
