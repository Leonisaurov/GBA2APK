"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const api=require("../audio-sequence-template"),players=require("../audio-player-descriptors");
const [dir]=process.argv.slice(2),BASE=0x08000000;
for(const [id,consumer,open,table,region] of [[0,0x282,0x420,0x640,0x02000000],[1,0x350,0x490,0x720,0x03000000]]){
    const stem=dir+"/audio-player-"+id,b=Buffer.alloc(0x2200);
    fs.readFileSync(stem+".gba").copy(b);
    const [initPtr,initState,token,workspace,,count]=fs.readFileSync(stem+".expect","utf8").trim().split(" ").map(Number);
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const ops=(p,s)=>s.split(" ").forEach((v,i)=>h(p+2*i,parseInt(v,16)));
    const lit=(p,reg,pool,v)=>{h(p,0x4800|(reg<<8)|((pool-((p+4)&~3))/4));w(pool,v);};
    const bl=(p,to)=>{
        const rel=to-p-4;
        h(p,0xf000|((rel>>12)&2047));h(p+2,0xf800|((rel>>1)&2047));
    };
    const call=consumer+0x30,copy=0xc00+id*0x40,q=0xd80+id*0x80,s=0x1100+id*0x40,src=0x1600+id*0x50;
    const dest=region+0x680,voice=BASE+0x1900+0x10*id,wave=BASE+0x19c0;
    let l=(consumer+0x84)&~3;
    lit(consumer,0,l,count);lit(consumer+0x0a,6,l+4,BASE+table);lit(consumer+0x1e,0,l+8,workspace);
    ops(consumer+0x2a,"0000 0000 2234 0000 0000 2500 2600 01a8 0000 1840 0000 1934 1c21 2202 0000 0000 2000 6220 36a0 3501 2d01 ddf0 2761 e7fe");
    lit(call-6,0,l+12,dest);lit(call-4,1,l+16,BASE+src);bl(call,copy);
    lit(call+10,1,l+20,region+0x4800);lit(call+14,4,l+24,region+0x4c00);
    bl(call+22,open);
    ops(copy,"b530 1c05 1c2c 1c0b 2a0f d919 1c18 4328 2103 4008 2800 d113 1c29 cb01 c101 cb01 c101 cb01 c101 cb01 c101 3a10 2a0f d8f4 2a03 d904 cb01 c101 3a04 2a03 d8fa 1c0c 3a01 2001 4240 4282 d007 1c01 7818 7020 3301 3401 3a01 428a d1f8 1c28 bd30");
    lit(q,0,q+0xa0,dest);h(q+2,0x4682);
    ops(q+0x44,"2034 4344 19e6 1c30 4651 2234 0000 0000 1d38 1820 4649 6001 1c39 3108 1861 1c38 3011 1820 6008 1c39 310c 1861 1c38 3018 1820 6008 1c38 3014 1820 1c39 311a 1864 6004 0000 6368 1c28 1c31 0000 0000");
    bl(q+0x50,copy);lit(q+0x86,0,q+0xa4,token);bl(q+0x8e,s);
    ops(s,"b5f0 4647 b480 1c05 1c0f 6b69 0000 4281 d161 7ae8 78ba");
    lit(s+0x0c,0,s+0xa0,token);
    ops(s+0x4e,"6878 6328");ops(s+0x86,"00b1 1c38 3008 1840 6800 6420");
    const bytes=[1+id,0,33+id,12,0,0,0,0,0,0,0,0,0,0,0,0,0,200,7+id,178,
        0,0,0,0,200,16+id,189,3,190,100,205,13,0,0,0,0,205,7,9,191,40,207,55,86,
        205,12,23,2,206,177,0,0];
    bytes.forEach((v,i)=>b[src+i]=v);w(src+4,voice);
    w(voice-BASE,0x3500+128*id);w(voice-BASE+4,wave);
    const realPlayers=players.prepare(b).plans,result=api.prepare(b,realPlayers);
    assert.equal(result.plans.length,1);
    assert.equal(result.plans[0].source,BASE+src);assert.equal(result.plans[0].dest,dest);
    assert.equal(result.sites.size,5);
    for(const m of [
        x=>x.writeUInt16LE(0x2230,call-2),x=>x.writeUInt16LE(0xcb03,copy+26),
        x=>x.writeUInt16LE(0x3019,q+0x72),x=>x.writeUInt16LE(0x3004,s+0x8a),
        x=>x.writeUInt8(3,src),x=>x.writeUInt8(1,src+8),x=>x.writeUInt8(0x90,src+29),
        x=>x.writeUInt8(0xb1,src+39),x=>x.writeUInt8(1,src+20),x=>x.writeUInt8(1,src+50),
        x=>x.writeUInt32LE(0x04000000,voice-BASE+4)
    ]){
        const bad=Buffer.from(b);m(bad);assert.equal(api.inspect(bad,call),null);
    }
    fs.writeFileSync(dir+"/audio-sequence-"+id+".gba",b);
    const expected=Array.from({length:13},(_,i)=>b.readInt32LE(src+4*i));
    fs.writeFileSync(dir+"/audio-sequence-"+id+".expect",
        [initPtr,initState,token,dest,BASE+src,...expected].join(" ")+"\n");
    const moved=Buffer.from(b),pad=id?16:6,firstSetup=call-6,shifted=call+pad;
    // Move the complete post-initializer sequence, not its consumer or data.
    b.copy(moved,firstSetup+pad,firstSetup,call+42);
    for(let q=firstSetup;q<firstSetup+pad;q+=2)
        moved.writeUInt16LE(q===firstSetup+2?0x2207:0x46c0,q);
    function newLiteral(p,reg,slot){
        moved.writeUInt16LE(0x4800|(reg<<8)|((slot-((p+4)&~3))/4),p);
    }
    function newBranch(p,target){
        const d=target-p-4;
        moved.writeUInt16LE(0xf000|((d>>12)&2047),p);moved.writeUInt16LE(0xf800|((d>>1)&2047),p+2);
    }
    newLiteral(shifted-6,1,l+16);newLiteral(shifted-4,0,l+12);
    newLiteral(shifted+10,1,l+20);newLiteral(shifted+14,4,l+24);
    newBranch(shifted,copy);newBranch(shifted+22,open);
    const relocated=x=>api.prepare(x,players.prepare(x).plans);
    assert.equal(relocated(moved).plans.length,1);
    assert.equal(relocated(moved).plans[0].returnPc,BASE+shifted+5);
    for(const [pc,opcode] of [[firstSetup,0xe000],[firstSetup+2,0x6000],[shifted-4,0x4600],[shifted-2,0x2230]]){
        const broken=Buffer.from(moved);broken.writeUInt16LE(opcode,pc);
        assert.equal(relocated(broken).plans.length,0);
    }
    fs.writeFileSync(dir+"/audio-sequence-"+(id+2)+".gba",moved);
    fs.copyFileSync(dir+"/audio-sequence-"+id+".expect",dir+"/audio-sequence-"+(id+2)+".expect");

}
console.log("PASS four sequence templates across relocated initialization and 30 rejecting mutations");
