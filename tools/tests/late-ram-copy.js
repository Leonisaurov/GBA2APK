"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../crt-resource-audit"),ROM=0x08000000;
const dir=process.argv[2];
for(let i=0;i<12;i++){
    const b=Buffer.alloc(0x1c00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const computed=i>=4,leaf=i>=8,fast=!!(i&2);
    const entry=0x200+0x50*i,t=(i>=2?0x1430:0x430)+0x36*i,src=0xa00+0x40*i,pool=(t+96)&~3,
        dst=i&1?0x02001220+i*128:0x03001500+i*128,copy=t+(computed?26:14),call=copy+6,bx=t+60,marker=0x92+i;
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|((q-((p+4)&~3))/4));w(q,v);};
    const bl=(p,d)=>{const n=d-p-4;h(p,0xf000|((n>>12)&2047));h(p+2,0xf800|(n>>1&2047));};
    w(0,0xea000000|((entry-8)>>2));b[0xb2]=0x96;
    w(entry,0xe59f0000);w(entry+4,0xe12fff10);w(entry+8,ROM+t+1);
    lit(t,6,pool,0x04000130);h(t+2,0x8830);h(t+4,0x0840);h(t+6,0xd2fc);
    if(!computed){
        lit(t+8,0,pool+4,ROM+src);lit(t+10,1,pool+8,dst);
        lit(t+12,2,pool+12,fast?16:32);
    }else{
        lit(t+8,4,pool+4,ROM+src-16);h(t+10,0x0020);h(t+12,0x3010);
        lit(t+14,5,pool+8,dst+24);h(t+16,0x0029);h(t+18,0x3918);
        if(leaf){
            bl(t+20,t+74);
            h(t+74,fast?0x2204:0x2208);h(t+76,0x0092);h(t+78,0x4770);
        }else{h(t+20,fast?0x2204:0x2208);h(t+22,0x0092);}
        h(t+24,0x46c0);
    }
    h(copy,fast?0xdf0c:0xdf0b);
    if(i&1){lit(copy+4,2,pool+16,dst+1);h(copy+2,0x46c0);h(bx,0x4710);}
    else{lit(copy+2,3,pool+16,dst+1);h(copy+4,0x46c0);h(bx,0x4718);}
    bl(call,bx);h(call+4,0xe7fe);h(src,0x2700|marker);h(src+2,0x4770);
    // No fake export: recovery must come from the actual late call.
    const plan=api.proveArmStartupBanks(b);
    assert.equal(plan.length,1);assert.equal(plan[0].thumb,true);assert.equal(plan[0].site,ROM+copy);
    const source=leaf?"direct-leaf":computed?"constant-slice":"literal";
    assert.equal(plan[0].argumentsFrom,source);
    if(leaf){
        const unknown=Buffer.from(b);
        unknown.writeUInt16LE(0x683a,t+76);
        assert.equal(api.proveArmStartupBanks(unknown).length,0);
    }
    if(!computed){
        const overlap=Buffer.from(b),bank=pool+24;
        b.copy(overlap,bank,src,src+64);
        overlap.writeUInt32LE(ROM+bank,pool+4);
        const loadAt=t+12,argumentPool=bank+8;
        overlap.writeUInt16LE(0x4a00|((argumentPool-((loadAt+4)&~3))>>>2),loadAt);
        overlap.writeUInt32LE(fast?16:32,argumentPool);
        // A Word serving as a copy argument cannot also be in this executable bank.
        assert.equal(api.proveArmStartupBanks(overlap).length,0);
    }
    const wrong=Buffer.from(b);wrong.writeUInt16LE(computed?0x6820:b.readUInt16LE(t+12)^0x0100,t+12);
    assert.equal(api.proveArmStartupBanks(wrong).length,0);
    const badExport=Buffer.from(b);badExport.writeUInt16LE(0x4700,bx);
    assert.equal(api.proveArmStartupBanks(badExport).length,0);
    const merePointer=Buffer.from(b);merePointer.writeUInt16LE(0x46c0,call);
    assert.equal(api.proveArmStartupBanks(merePointer).length,0);
    fs.writeFileSync(`${dir}/late-ram-${i}.gba`,b);
    fs.writeFileSync(`${dir}/late-ram-${i}.expect`,`${dst} ${marker} ${source}\n`);
}
