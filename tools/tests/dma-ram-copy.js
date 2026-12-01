"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../crt-resource-audit"),ROM=0x08000000;
const dir=process.argv[2];
for(let n=0;n<10;n++){
    const i=n===9?7:n%8,multi=n>=8,b=Buffer.alloc(0x1200),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const boot=0x100+32*i,t=0x400+42*i,src=0xa00+32*i,pool=(t+96)&~3,veneer=pool+32;
    const arm=!!(i&4),wide=!!(i&2),dest=(i&1?0x02001400:0x03001500)+128*i,marker=0x72+i;
    const [base,rs,rd,rc]=Array.from({length:4},(_,r)=>(i+2*r+(r>>1))&7);
    const literal=(p,r,q,v)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))/4));w(q,v);};
    const str=(p,r,delta)=>h(p,0x6000|(delta<<6)|(base<<3)|r);
    const bl=(p,d)=>{const n=d-p-4;h(p,0xf000|(n>>12&2047));h(p+2,0xf800|(n>>1&2047));};
    w(0,0xea000000|(boot-8)/4);b[0xb2]=0x96;
    w(boot,0xe59f0000);w(boot+4,0xe12fff10);w(boot+8,ROM+t+1);
    literal(t,6,pool,0x04000130);h(t+2,0x8830);h(t+4,0x0840);h(t+6,0xd2fc);
    const control=(wide?0x84000000:0x80000000)+(wide?8:16);
    const args=[[base,0x040000d4],[rs,ROM+src],[rd,dest],[rc,control]];
    for(let j=0;j<4;j++){const [reg,val]=args[(i+j)%4];literal(t+8+2*j,reg,pool+4+4*j,val);}
    str(t+16,rs,0);str(t+18,rd,1);str(t+20,rc,2);
    literal(t+22,3,pool+20,dest+Number(!arm));bl(t+24,t+54);
    h(t+28,multi?0xe040:0xe7fb);h(t+54,0x4718); // Either await B or loop through the installed code.
    const second=t+160,pool2=(second+48)&~3;
    if(multi){
        literal(second,6,pool2,0x04000130);h(second+2,0x8830);
        h(second+4,0x0880);h(second+6,0xd2fc);
        literal(second+8,0,pool2+4,ROM+src);literal(second+10,1,pool2+8,dest);
        literal(second+12,2,pool2+12,0x04000008);h(second+14,0xdf0b);
        literal(second+16,3,pool2+16,dest+Number(!arm));bl(second+18,t+54);h(second+22,0xe7fe);
    }
    [0xe7fd4778,0xe59fc000,0xe12fff1c,dest+Number(!arm)].forEach((v,j)=>w(veneer+4*j,v));
    if(arm){w(src,0xe3a07000|marker);w(src+4,0xe12fff1e);}
    else {h(src,0x2700|marker);h(src+2,0x4770);}
    const prove=x=>api.proveArmStartupBanks(x).filter(p=>p.dma);
    if(multi){
        const copies=api.proveArmStartupBanks(b);
        assert.equal(copies.length,2);
        assert.equal(copies[0].bankKey,copies[1].bankKey);
        const conflict=Buffer.from(b);
        b.copy(conflict,0xd00,src,src+32);
        if(arm)conflict.writeUInt32LE(0xe3a07001,0xd00);else conflict.writeUInt16LE(0x2701,0xd00);
        conflict.writeUInt32LE(ROM+0xd00,pool2+4);
        assert.equal(api.proveArmStartupBanks(conflict).length,0);
    }
    const plan=prove(b);
    assert.equal(plan.length,1);assert.equal(plan[0].site,ROM+t+20);
    assert.deepEqual(plan[0].instructions.map(x=>x.thumb),[!arm,!arm]);
    assert.deepEqual(plan[0].spans,[0,arm?8:4]);

    // Fixed destination, zero/DMA maximum count, foreign port, oversized
    // source, wrong mode, and missing export must not authorize execution.
    const slot=r=>pool+4+4*((r+4-i%4)%4);
    for(const [offset,bad] of [[slot(3),control+0x00200000],[slot(3),control&0xffff0000],
        [slot(0),0x040000c8],[slot(1),ROM+b.length-4],[slot(3),control+0x10000000],
        [veneer+12,0x04000000]]){
        const m=Buffer.from(b);m.writeUInt32LE(bad>>>0,offset);assert.equal(prove(m).length,0);
    }
    fs.writeFileSync(`${dir}/dma-ram-${n}.gba`,b);
    fs.writeFileSync(`${dir}/dma-ram-${n}.expect`,`${dest} ${marker} ${arm?8:4} ${control&65535}\n`);
}
