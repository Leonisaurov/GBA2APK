"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,output=process.argv[2];
const A=require("../gbfs-archive-lookup").classicGbfsLookup,M=require("../gbfs-member-lookup").classicGbfsMembers;
const fixture=fs.readFileSync(output+"/gbfs-hit.gba"),arch=0x2600;
for(const [id,start] of [["one",0x500],["two",0x750]]){
    const r=Buffer.from(fixture),h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v,p);
    const p=start,copy=start+0x90,search=start+0x110,wrapper=start+0x200,compare=start+0x260;
    const main=0x2a0,resume=main+4;
    const seq=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,target)=>{
        const d=(target-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));
    };
    const lit=(p,reg,ref,value)=>{
        const d=ref-((p+4)&~3);assert.equal(d&3,0);assert.ok(d>=0&&d<=1020);
        h(p,0x4800|reg<<8|d>>>2);w(ref,value);
    };
    seq(p,0xb570,0x8a85,0xb088,0x8ac6,0x2218,0x1945,0x0004,0xa802,0,0,0,0x0032,
        0x9300,0x0029,0x2320,0xa802,0,0,0x2800,0xd001,0x69c0,0x1820,0xb008,0xbc70,0xbc02,0x4708);
    seq(copy,0x0003,0xb530,0x001d,0x2a00,0xd006,0x780c,0x3a01,0x702c,0x3301,0x3101,0x2c00,0xd1f5,
        0x2100,0x189a,0x4293,0xd102,0xbc30,0xbc02,0x4708,0x7019,0x3301,0xe7f7);
    seq(search,0xb5f0,0xb085,0x1e14,0x9002,0x9103,0x9301,0xd013,0x2b00,0xd011,0x2700,0x9d01,0x193e,
        0x0876,0x4375,0x9b03,0x195d,0x0029,0x9802,0x9b0a,0xf000,0xf80e,0x2800,0xdb09,0xd003,
        0x1c77,0x42a7,0xd3ee,0x2500,0x0028,0xb005,0xbcf0,0xbc02,0x4708,0x0034,0xe7f5,0x4718);
    seq(wrapper,0xb510,0x2218,0,0,0xbc10,0xbc02,0x4708);
    seq(compare,0xb530,0x2400,0x3901,0x42a2,0xd101,0x2000,0xe005,0x5d03,
        0x3401,0x5d0d,0x42ab,0xd0f6,0x1b58,0xbc30,0xbc02,0x4708);
    bl(p+16,copy);lit(p+20,3,p+56,(ROM+wrapper)|1);bl(p+32,search);bl(wrapper+4,compare);
    const names=["map.bin","script","unlisted","map.bi"];
    const expected=names.map(s=>{
        for(let i=0;i<2;i++){
            const q=arch+32+i*32, name=r.subarray(q,q+24).toString("ascii").split("\0")[0];
            if(name===s)return ROM+arch+r.readUInt32LE(q+28);
        }
        return 0;
    });
    const dst=0x02001800;
    h(resume,0x0007);lit(resume+2,4,0x348,dst);
    // Keep all four exact return values by storing each before moving R7.
    for(const [i,name] of names.entries()){
        const q=resume+4+i*10,addr=0xd20+i*0x20;
        r.write(name,addr);
        h(q,0x0038);lit(q+2,1,0x34c+i*4,ROM+addr);bl(q+4,p);h(q+8,0x6020|(i<<6));
    }
    h(resume+44,0xe7fe);
    const result=M(r,A(r));
    assert.deepEqual(result.plans,[{entry:ROM+p,archive:ROM+arch,queries:4,entries:2}]);
    assert.equal(result.sites.size,5);
    for(const mutate of [
        x=>x.writeUInt16LE(0x2217,p+8),x=>x.writeUInt16LE(0x2321,p+28),
        x=>x.writeUInt16LE(0x7814,copy+10),x=>x.writeUInt32LE(ROM+wrapper,p+56),
        x=>x.writeUInt16LE(0x4376,search+26),x=>x.writeUInt16LE(0x2217,wrapper+2),
        x=>x.writeUInt16LE(0x5d4d,compare+18),x=>x.write("zzz.bin",arch+32),
    ]){
        const x=Buffer.from(r);mutate(x);assert.equal(M(x,A(x)).sites.size,0);
    }
    fs.writeFileSync(`${output}/gbfs-member-${id}.gba`,r);
    fs.writeFileSync(`${output}/gbfs-member-${id}.expect`,[dst,ROM+resume+44,ROM+arch,ROM+p,...expected,0].join(" ")+"\n");
    if(id==="one"){
        h(wrapper+2,0x2217);
        fs.writeFileSync(`${output}/gbfs-member-reject.gba`,r);
        fs.writeFileSync(`${output}/gbfs-member-reject.expect`,[dst,ROM+resume+44,ROM+arch,ROM+p,...expected,1].join(" ")+"\n");
    }
}
console.log("PASS bounded member lookup candidate, independent positive and negative name oracle and structural negatives");
