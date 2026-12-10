"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../save-section-layout");
const [dir]=process.argv.slice(2),ROM=0x08000000;
for(const [id,fn,driver,packer,table,n1,n2] of [
    [0,0x340,0x570,0x6a0,0x900,3,5],[1,0x358,0x5b0,0x720,0xa20,6,7]]){
    const b=Buffer.alloc(0xe00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const ops=(p,list)=>list.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const total=1+n1+n2,middle=1+n1,footer=0x7f4+0x400*id;
    const dirRam=0x03001800+0x200*id,bases=dirRam+0xc0;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+0x221);
    bl(0x220,fn);h(0x224,0x2767);h(0x226,0xe7fe);
    ops(fn,[0xb530,0,0,0,0x8811,0x6800,0x1840,0x6018,0x8850,0x8098,0,0x3308,0x3204,0x2400|n1-1,
        0x8810,0x6829,0x1809,0x6019,0x8850,0x8098,0x3308,0x3204,0x3c01,0x2c00,0xdaf4,0x2400|middle,
        0,0,0,0x1c0b,0x3300|8*middle,0x1c02,0x3200|4*middle,0x8810,0x6829,0x1809,0x6019,0x8850,
        0x8098,0x3308,0x3204,0x3401,0x2c00|total-1,0xddf4,0xbc30,0xbc01,0x4700]);
    [[2,3,dirRam],[4,0,bases],[6,2,ROM+table],[20,5,bases+4],[52,1,dirRam],[54,5,bases+8],[56,0,ROM+table]]
      .forEach(([d,r,v],i)=>lit(fn+d,r,fn+0x70+4*i,v));
    const adapter=fn+0xb0;
    lit(adapter,1,adapter+8,dirRam);bl(adapter+2,driver);
    ops(driver,[0xb5f0,0x1c0f,0x0400,0x0c02,0x4900,0x4800,0x6008,0x4800,0x4282,0xd00d,0x1c10,0x1c39,0,0]);
    bl(driver+0x18,packer);h(driver+0x64,0x2c00|total-1);h(driver+0x66,0xd9f6);
    ops(packer+0x3a,[0x00f0,0x1900,0x6801,0x468a,0x8884]);
    ops(packer+0x64,[0x4660,0x6801,0,0x1888,0x8006]);
    lit(packer+0x68,2,packer+0xb0,footer);
    ops(packer+0x84,[0x42a3,0xd20b,0x4662,0x6811,0x18c9,0x4656,0x18f0,0x7800,0x7008,0x1c58,
        0x0400,0x0c03,0x42a3,0xd3f4]);
    const rows=[];
    for(const [group,count] of [1,n1,n2].entries()){
        let cursor=0;
        for(let i=0;i<count;i++){
            const bytes=0x100+4*(i+2*group+id),row=table+rows.length*4;
            h(row,cursor);h(row+2,bytes);rows.push({offset:cursor,bytes});cursor+=bytes;
        }
    }
    const result=api.prepare(b);
    assert.deepEqual(result.plans,[{site:ROM+fn,source:ROM+table,dest:dirRam,middle,sections:rows}]);
    assert.equal(result.sites.size,6);
    for(const m of [
        x=>x.writeUInt16LE(0xd3f4,fn+0x30),x=>x.writeUInt16LE(0xd3f4,fn+0x56),
        x=>x.writeUInt16LE(0x3310,fn+0x3c),x=>x.writeUInt32LE(dirRam+4,fn+0x80),
        x=>x.writeUInt16LE(0x22,table+2),x=>x.writeUInt16LE(0x1ff8,table+2),
        x=>x.writeUInt16LE(4,table+4),x=>x.writeUInt32LE(dirRam+16,adapter+8),
        x=>x.writeUInt16LE(0x8880,packer+0x42),x=>x.writeUInt16LE(0x2c01,driver+0x64)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(api.prepare(bad).plans.length,0);}
    fs.writeFileSync(`${dir}/save-sections-${id}.gba`,b);
    fs.writeFileSync(`${dir}/save-sections-${id}.expect`,[dirRam,bases,ROM+table,middle,
        ...rows.flatMap(r=>[r.offset,r.bytes])].join(" ")+"\n");
}
console.log("PASS two independently validated save section layouts plus 20 mutations");
