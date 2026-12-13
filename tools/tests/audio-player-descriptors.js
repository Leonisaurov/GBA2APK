"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../audio-player-descriptors");
const [dir]=process.argv.slice(2),BASE=0x08000000;
for(const [id,consumer,open,table,count,region] of [
    [0,0x282,0x420,0x640,2,0x02000000],[1,0x350,0x490,0x720,5,0x03000000]]){
    const b=Buffer.alloc(0x1600),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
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
    const playerMain=0xa00+id*0x40,mixer=0xb20+id*0x100,slot=mixer+0x90,callbacks=0x1000+id*0x200;
    lit(open+0x5a,0,open+0x88,BASE+playerMain+1);
    lit(playerMain,2,playerMain+24,token);
    ops(playerMain+2,"6b43 429a d000 4770 3301 6343 b501");
    lit(mixer,0,mixer+0x80,initPtr);ops(mixer+2,"6804 6826");
    lit(mixer+6,0,mixer+0x84,token);ops(mixer+8,"4286 d13e 1c70 6020");
    lit(mixer+16,1,mixer+0x88,workspace+0x100);
    ops(mixer+46,"1c0a 3280");h(mixer+54,0x3184);h(mixer+60,0x61e5);
    for(const [i,[off,store]] of [[18,0x6208],[22,0x6448],[26,0x64c8],[30,0x6708],[34,0x6748],[38,0x6788],
        [42,0x67c8],[50,0x6010],[56,0x6008],[62,0x62a0],[66,0x62e0],[70,0x6320]].entries()){
        const q=callbacks+i*0x20;
        lit(mixer+off,0,slot+i*4,BASE+q+1);h(mixer+off+2,store);
        h(q,0xb500);h(q+2,0x2770+i);h(q+4,0xbd00);
    }
    assert.deepEqual([...api.prepare(b).callbackTargets],[BASE+playerMain+1,...Array.from({length:12},(_,i)=>BASE+callbacks+i*32+1)]);
    const brokenMixer=Buffer.from(b);brokenMixer.writeUInt16LE(0x6321,mixer+72);
    assert.equal(api.prepare(brokenMixer).callbackTargets.size,1);
    const brokenToken=Buffer.from(b);brokenToken.writeUInt32LE(token+1,playerMain+24);
    const rejected=api.prepare(brokenToken);
    assert.equal(rejected.callbackTargets.size,0);
    assert.deepEqual(rejected.plans,[plan],"invalid player authentication must not publish a stop token");
    const compact=0xcd0+0x80*id,note=0xe40+0xa0*id,control=note+0x50;
    lit(compact,0,compact+76,initPtr);ops(compact+2,"6005 9300");
    ops(compact+16,"2008 71a8 200f 71e8");
    lit(compact+24,0,compact+80,BASE+note+1);h(compact+26,0x63a8);
    lit(compact+28,0,compact+84,BASE+control+1);ops(compact+30,"62a8 62e8 6328 63e8");
    ops(compact+46,"636c 2080 02c0");
    lit(compact+56,0,compact+88,token);ops(compact+58,"6028 b001 bc30 bc01 4700");
    ops(note,"b5f0 4644 464d 4656 465f b4f0");h(control,0x4770);
    const compactTargets=api.prepare(b).callbackTargets;
    assert.equal(compactTargets.size,15);assert.ok(compactTargets.has(BASE+note+1)&&compactTargets.has(BASE+control+1));
    const wrongOwner=Buffer.from(b);wrongOwner.writeUInt32LE(0x04000000,compact+76);
    assert.equal(api.prepare(wrongOwner).callbackTargets.size,13);
    fs.writeFileSync(`${dir}/audio-player-${id}.gba`,b);
    fs.writeFileSync(`${dir}/audio-player-${id}.expect`,[initPtr,initState,token,workspace,BASE+table,count,
        ...rows.flatMap(r=>[r.player,r.track,r.number,r.priority]),BASE+playerMain+1,BASE+callbacks+1].join(" ")+"\n");
    const variant=Buffer.from(b);
    if(id===0){
        [0x2300|count,0x1c18,0x46c0].forEach((op,i)=>variant.writeUInt16LE(op,consumer+2*i));
    }else{
        variant.writeUInt16LE((b.readUInt16LE(consumer)&255)|0x4a00,consumer);
        variant.writeUInt16LE(0x0412,consumer+2);
        variant.writeUInt16LE(0x0c10,consumer+4);
        variant.writeUInt32LE((0xbeef0000|count)>>>0,l);
    }
    // An executable, authenticated PlayerMain publishes its stop token in the
    // descriptor. Count-encoding aliases must preserve it as well as the rows.
    assert.deepEqual(api.prepare(variant).plans,[{...plan,stopToken:token}]);
    assert.deepEqual([...api.prepare(variant).callbackTargets],[...compactTargets]);
    for(const op of [0xe000,0x6800,0x4718,0x2000]){
        const broken=Buffer.from(variant);
        broken.writeUInt16LE(op,consumer+(id===0?2:4));
        assert.deepEqual(api.prepare(broken).plans,[]);
    }
    const tooMany=Buffer.from(variant);
    if(id===0)tooMany.writeUInt16LE(0x2321,consumer);
    else tooMany.writeUInt32LE(0xbeef0021,l);
    assert.deepEqual(api.prepare(tooMany).plans,[]);
    fs.writeFileSync(`${dir}/audio-player-${id+2}.gba`,variant);
    fs.copyFileSync(`${dir}/audio-player-${id}.expect`,`${dir}/audio-player-${id+2}.expect`);

}
console.log("PASS four audio descriptor groups, count aliases/normalization, mixer callbacks and guards");
