"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../direct-sound-tables");
const [dir]=process.argv.slice(2),BASE=0x08000000;
for(const [id,r,p,t,n] of [[0,0x2c0,0x444,0x700,8],[1,0x350,0x4e0,0x7a0,14]]){
    const b=Buffer.alloc(0xb00),h=(x,v)=>b.writeUInt16LE(v,x),w=(x,v)=>b.writeUInt32LE(v>>>0,x);
    const ops=(p,s)=>s.split(" ").forEach((v,i)=>h(p+2*i,parseInt(v,16)));
    const lit=(p,reg,pool,v)=>{h(p,0x4800|(reg<<8)|((pool-((p+4)&~3))/4));w(pool,v);};
    const bl=(p,to)=>{
        const rel=to-p-4;
        h(p,0xf000|((rel>>12)&2047));h(p+2,0xf800|((rel>>1)&2047));
    };
    const ram=0x02000800+id*0x100,rateSel=id+3;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,BASE+0x221);
    lit(0x220,4,0x260,ram);lit(0x222,2,0x264,rateSel<<16);bl(0x224,r-2);
    ops(0x228,"2001 2125 2280");bl(0x22e,p-16);
    lit(0x232,3,0x260,ram);h(0x234,0x6218); // STR R0,[R3,#32]
    ops(0x236,"2004 213c 2200");bl(0x23c,p-16);
    lit(0x240,3,0x260,ram);ops(0x242,"6258 277b e7fe");
    h(r-2,0xb500);
    ops(r,"20f0 0300 4010 0c02 2600 7222 0000 1e50 0040 1840 8805 6125 20c6 00c0 1c29 0000 0000 72e0 0000 4368 0000 1840 0000 0000 0000 1c01 6161 2080 0440 0000 0000 3001 1040 61a0 0000 8006 0000 0000 1c29 0000 0000 4240 8020 bc08 4718");
    const helper=r+0x68;h(helper,0x4770);
    for(const x of [0x1e,0x2e,0x3a,0x4e])bl(r+x,helper);
    const refs=[[0x0c,1,BASE+t],[0x24,0,100],[0x28,1,5],[0x2c,1,10],[0x44,0,0x04000102],[0x48,4,0x04000100],[0x4a,0,10000]];
    refs.forEach(([off,reg,v],i)=>lit(r+off,reg,r+0x80+4*i,v));
    const note=t+2*n,coeff=note+132,noise=coeff+24;
    ops(p-16,"b5f0 0600 0e00 0609 0e0d 0612 0e12 4694");
    ops(p,"2804 d111 2d14 d801 2500 e006 1c28 3815 0600 0e05 2d3b d900 253b 0000 1828 7800 e033 0000 0000 0000 2d23 d803 2000 4684 2500 e008 1c28 3824 0600 0e05 2d82 d902 2582 21ff 468c 0000 18e8 7806 0000 220f 1c30 4010 0040 1900 2700 5fc1 1130 1c0e 4106 1c68 18c0 7801 1c08 4010 0040 1900 2200 5e80 1109 4108 1b80 4667 4347 1c38 1200 1830 2180 0109 1840 bcf0 bc02 4708");
    lit(p+0x1a,0,p+0x24,BASE+noise);lit(p+0x46,3,p+0x94,BASE+note);lit(p+0x4c,4,p+0x98,BASE+coeff);
    const periods=Array.from({length:n},(_,i)=>100+4*(id+i));
    periods.forEach((v,i)=>h(t+2*i,v));
    const coeffs=Array.from({length:12},(_,i)=>-1400+80*i+id*10);
    coeffs.forEach((v,i)=>h(coeff+2*i,v&65535));
    const frequencies=Array.from({length:11},(_,i)=>Array.from({length:12},(_,j)=>(i<<4)+j)).flat();
    frequencies.forEach((v,i)=>b[note+i]=v);
    Array.from({length:13},(_,i)=>13-i).flatMap(i=>[7,6,5,4].map(j=>(i<<4)+j))
        .concat([7,6,5,4,3,2,1,0]).forEach((v,i)=>b[noise+i]=v);
    const plan={rate:r+20,noise:p+30,noteA:p+74,noteB:p+102,coeffA:p+90,coeffB:p+114,
        base:BASE+t,note:BASE+note,coeff:BASE+coeff,noiseBase:BASE+noise,periods,coeffs};
    assert.deepEqual(api.find(b),[plan]);
    for(const mutate of [
        x=>x.writeUInt16LE(0x6805,r+0x14),x=>x.writeUInt32LE(0x04000106,r+0x90),
        x=>x.writeUInt16LE(0xf803,r+0x20),x=>x.writeUInt32LE(BASE+note+2,p+0x94),
        x=>x.writeUInt32LE(BASE+coeff+4,p+0x98),x=>x.writeUInt32LE(BASE+noise+4,p+0x24),
        x=>x.writeUInt16LE(0x2d81,p+0x3c),x=>x.writeUInt8(0x0c,note+11),
        x=>x.writeUInt8(0xff,noise+59),x=>x.writeUInt16LE(4304,t),x=>x.writeUInt16LE(0,coeff+22),
    ]){
        const bad=Buffer.from(b);mutate(bad);assert.deepEqual(api.find(bad),[]);
    }
    fs.writeFileSync(`${dir}/direct-sound-${id}.gba`,b);
    const pitch=2048+(coeffs[1]+coeffs[2])/2;
    fs.writeFileSync(`${dir}/direct-sound-${id}.expect`,[ram,periods[rateSel-1],pitch,0x44,BASE+t,BASE+coeff,BASE+noise,BASE+note].join(" ")+"\n");
}
console.log("PASS two direct-sound groups and 22 rejecting mutations");
