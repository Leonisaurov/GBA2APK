"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../crt-resource-audit");
const dir=process.argv[2],ROM=0x08000000;
for(let i=0;i<4;i++){
    const b=Buffer.alloc(0x1c00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const entry=0x120+i*32,t=0x600+i*0x102,pool=(t+96)&~3,via=t+64,
        sa=0xabc+i*128,sb=0xb20+i*128,a=(i?0x02000000:0x03000000)+0x420,
        z=(i?0x03000000:0x02000000)+0x690,dma=i>=2,after=t+(dma?30:24),site=t+(dma?28:22);
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|((q-((p+4)&~3))/4));w(q,v);};
    const jump=(p,q)=>h(p,0xe000|((q-p-4)>>1&2047));
    const bc=(p,q)=>h(p,0xd200|((q-p-4)>>1&255));
    const bl=(p,q)=>{const d=q-p-4;h(p,0xf000|d>>12&2047);h(p+2,0xf800|d>>1&2047);};
    w(0,0xea000000|(entry-8)/4);b[0xb2]=0x96;
    w(entry,0xe59f0000);w(entry+4,0xe12fff10);w(entry+8,ROM+t+1);
    lit(t,6,pool,0x04000130);h(t+2,0x8830);h(t+4,0x0840);bc(t+6,t+16);
    lit(t+8,0,pool+4,ROM+sa);lit(t+10,1,pool+8,a);
    if(dma)lit(t+12,2,pool+28,0x84000010);else h(t+12,0x2220);
    jump(t+14,t+22);
    lit(t+16,0,pool+12,ROM+sb);lit(t+18,1,pool+16,z);
    if(dma)lit(t+20,2,pool+32,0x84000014);else h(t+20,0x2228);
    if(dma){lit(t+22,4,pool+36,0x040000d4);h(t+24,0x6020);h(t+26,0x6061);h(t+28,0x60a2);}
    else h(t+22,0xdf0b);
    h(after,0x8830);h(after+2,0x0840);bc(after+4,after+14);
    lit(after+6,3,pool+20,a+1);bl(after+8,via);jump(after+12,after+20);
    lit(after+14,3,pool+24,z+1);bl(after+16,via);h(after+20,0xe7fe);h(via,0x4718);
    h(sa,0x2740+i);h(sa+2,0x4770);h(sb,0x2780+i);h(sb+2,0x4770);
    const plans=api.proveArmStartupBanks(b);
    assert.equal(plans.length,2);
    assert.ok(plans.every(p=>p.mechanism===(dma?"DMA3":"CpuSet")));
    assert.deepEqual(plans.map(p=>[p.site,p.source,p.dest,p.bytes,p.argumentsFrom]),[
        [ROM+site,ROM+sa,a,64,"branch-alternatives"],[ROM+site,ROM+sb,z,80,"branch-alternatives"]]);
    for(const [where,value,width] of [[t+18,0x6801,2],[dma?pool+32:t+20,dma?0x84000000:0x2200,dma?4:2],[pool+16,a,4]]){
        const bad=Buffer.from(b);
        if(width===2)bad.writeUInt16LE(value,where);else bad.writeUInt32LE(value>>>0,where);
        assert.equal(api.proveArmStartupBanks(bad).length,0);
    }
    fs.writeFileSync(`${dir}/ram-diamond-${i}.gba`,b);
    fs.writeFileSync(`${dir}/ram-diamond-${i}.expect`,`${a} ${z} ${0x40+i} ${0x80+i}\n`);
}
console.log("PASS distinct static RAM-copy arguments for both branch paths; three unsupported mutations each");
