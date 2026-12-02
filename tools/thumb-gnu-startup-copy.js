"use strict";
// GNU crt0's Thumb word loop, reached from the ROM ARM startup branch.
// Produce only call-site-owned read plans; the original stores, flags,
// loop, writeback, and zero-size path are deliberately not replaced.
const ROM=0x08000000, MAX_BYTES=4096;
function collect(rom){
    const plans=[],fit=(p,n)=>Number.isInteger(p)&&p>=0&&p+n<=rom.length;
    const w=p=>rom.readUInt32LE(p),h=p=>rom.readUInt16LE(p);
    const seq=(p,ops)=>fit(p,ops.length*2)&&ops.every((v,i)=>h(p+i*2)===v);
    const armB=p=>fit(p,4)&&(w(p)>>>24)===0xea?p+8+((w(p)<<8)>>6):-1;
    const bl=p=>{
        if(!fit(p,4)||(h(p)&0xf800)!==0xf000||(h(p+2)&0xf800)!==0xf800)return -1;
        return p+4+((h(p)<<21)>>9)+((h(p+2)&2047)<<1);
    };
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const first=armB(0),arm=armB(first),t=arm+0x28,loop=t+0x92;
    if(arm<0||!fit(arm,0x28)||w(arm)!==0xe3a00301||w(arm+4)!==0xe5800208||
        w(arm+8)!==0xe3a00012||w(arm+12)!==0xe129f000||(w(arm+16)>>>12)!==0xe59fd||
        w(arm+20)!==0xe3a0001f||w(arm+24)!==0xe129f000||(w(arm+28)>>>12)!==0xe59fd||
        w(arm+32)!==0xe28f0001||w(arm+36)!==0xe12fff10)return plans;
    if(!lit(t,0)||!lit(t+0x10,3)||!lit(t+0x28,0)||!lit(t+0x2a,1)||!lit(t+0x32,0)||!lit(t+0x34,1)||
        !seq(t+2,[0x0140,0xd20b,0x4678,0x0140,0xd30d,0x2202,0x0612])||
        !seq(t+0x12,[0x1a9b,0x1c16,0x0091])||bl(t+0x18)!==loop+2||
        !seq(t+0x1c,[0x4730,0x2140,0x0309,0x01c8])||bl(t+0x24)!==t+0x7e||
        !seq(t+0x2c,[0x1a09])||bl(t+0x2e)!==t+0x7e||
        !seq(t+0x36,[0x1a09])||bl(t+0x38)!==t+0x7e||
        !seq(t+0x7e,[0x2203,0x1889,0x4391,0xd003,0x2200,0xc004,0x3904,0xd1fc,0x4770,0x4718])||
        !seq(loop,[0x1aa3,0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770]))return plans;
    if(!lit(t+0x50,2)||!lit(t+0x52,1)||!seq(t+0x54,[0x1a53,0xd002])||
        !lit(t+0x58,2)||bl(t+0x5a)!==loop+2)return plans;
    // Prove all three fixed-layout linker-initializer callers before
    // admitting any. The separate conditional size-taking call is not
    // lowered here and continues to fail closed for cartridge bytes.
    for(const offset of [0x3c,0x46,0x5e]){
        const p=t+offset,a=lit(p,1),b=lit(p+2,2),e=lit(p+4,4);
        if(bl(p+6)!==loop||!a||!b||!e||[a,b,e].some(x=>x.at<loop+20))return [];
        const src=a.value,dst=b.value,end=e.value,n=end-dst;
        if(((src|dst|end)&3)||n<0||n>MAX_BYTES||
            ![[0x02000000,0x02040000],[0x03000000,0x03008000]].some(([lo,hi])=>dst>=lo&&end<=hi)||
            src-ROM<loop+20||!fit(src-ROM,n))return [];
        if(!n)continue;
        const words=Array.from({length:n/4},(_,i)=>w(src-ROM+4*i));
        plans.push({site:ROM+loop+10,link:ROM+p+11,src,dst,end,words});
    }
    return plans;
}
function guard(plans){
    return plans.map((p,i)=>
      `if(R[14]==${p.link}&&R[4]==${p.end}&&R[2]>=${p.dst}&&R[2]<${p.end}&&((R[2]-${p.dst})&3)==0&&R[3]==${p.end}-R[2]&&R[1]==${p.src}+(R[2]-${p.dst})){R[0]=NativeGnuCrtWords.word${i}((R[2]-${p.dst})>>>2);R[1]+=4;}else `).join("");
}
function emitJava(dir,plans){
    const fs=require("node:fs"),path=require("node:path");
    const methods=plans.map((p,i)=>`static int word${i}(int index){switch(index){
${p.words.map((v,k)=>`case ${k}:return 0x${v.toString(16)};`).join("\n")}
default:throw new IllegalStateException("GNU CRT word fuera de rango");}}`).join("\n");
    fs.writeFileSync(path.join(dir,"NativeGnuCrtWords.java"),`package com.gba2apk.game;
final class NativeGnuCrtWords {
${methods}
}
`);
}
module.exports={collect,guard,emitJava};
