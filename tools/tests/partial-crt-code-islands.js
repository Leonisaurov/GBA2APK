"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),out=process.argv[2],ROM=0x08000000;
const api=require("../crt-resource-audit");
const {classify}=require("../cpuset-bank-audit");
for(const [id,start,src,RAM,length] of [[0,0x240,0x1200,0x03000100,0x22e0],[1,0x2b0,0x1480,0x020011c0,0x20c0]]){
    const b=Buffer.alloc(0x4400),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const arm=RAM+0x20,thumb=RAM+0x91,opaque=RAM+0xd0,table=start+64,pool=start+116,export_=start+148;
    const literal=(p,r,s,v)=>{w(p,0xe59f0000|(r<<12)|(s-p-8));w(s,v);};
    w(0,0xea000000|((start-8)/4));b[0xb2]=0x96;
    [0xe28f4038,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb].forEach((x,i)=>w(start+4*i,x));
    for(const [i,t] of [arm,thumb].entries()){
        const p=start+20+12*i;
        literal(p,2,pool+4*i,t);w(p+4,0xe1a0e00f);w(p+8,0xe12fff12);
    }
    w(start+44,0xeafffffe);
    [ROM+src,RAM,0x84000000|length/4,0,0,0].forEach((x,i)=>w(table+4*i,x));
    [0x46c04778,0xe51ff004,opaque].forEach((x,i)=>w(export_+4*i,x));
    w(src+0x20,0xe59f5018);w(src+0x24,0xe12fff1e);w(src+0x40,0x6754+id);
    const ret=id?0:1,thumbFrame=[0xb510,0x4644,0xb410,0xb081,0x2667+id,0x9600,
        0xb001,0xbc04,0x4690,0xbc10,0xbc00|1<<ret,0x4700|ret<<3];
    thumbFrame.forEach((word,i)=>h(src+0x90+2*i,word));
    w(src+0xd0,0xe12fff17);w(src+0x1018,0xf251197a);
    assert.equal(api.closedPlans(b).length,0);
    const row=api.closedPlans(b,true)[0].rows[0];
    assert.deepEqual(row.bank.entryPoints,[arm,thumb]);assert.deepEqual(row.bank.ignored,[opaque]);
    assert.equal(row.bank.partial,true);assert.deepEqual(row.bank.spans,[0x20,0x28,0x90,0xa8]);
    assert.deepEqual(row.bank.literals,[0x40]);
    const bank={source:ROM+src,dest:RAM,bytes:length,entryPoints:[thumb,RAM+0xc1]};
    // A separate, exported Thumb function cannot skip the first entry's
    // prologue by branching into the framed epilogue.
    const branched=Buffer.from(b);
    branched.writeUInt16LE(0xe000|(((0xa0-0xc4)/2)&2047),src+0xc0);
    assert.ok(classify(branched,bank).findings.includes("entrada al interior de un marco Thumb"));
    assert.ok(classify(b,{...bank,entryPoints:[thumb,RAM+0xa1]}).findings.includes("entrada al interior de un marco Thumb"));
    for(const edit of [x=>x.writeUInt32LE(0xe12fff17,src+0x24),
        x=>x.writeUInt16LE(0xb000,src+0x9c),x=>x.writeUInt16LE(0x9603,src+0x9a),
        x=>x.writeUInt16LE(0xe007,src+0x98)]){
        const bad=Buffer.from(b);edit(bad);
        const proof=api.closedPlans(bad,true)[0].rows[0].bank;
        assert.equal(proof.entryPoints.length,1);
        assert.equal(proof.ignored.length,2);
    }
    fs.writeFileSync(out+"/mixed-"+id+".gba",b);
    fs.writeFileSync(out+"/mixed-"+id+".expected",[RAM,arm,thumb,opaque,0x6754+id,0x67+id].join(" ")+"\n");
}
console.log("PASS isolated executable islands in two relocated mixed banks larger than 8 KiB");
