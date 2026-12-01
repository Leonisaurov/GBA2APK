"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../crt-resource-audit"),ROM=0x08000000;
const dir=process.argv[2];
for(let i=0;i<8;i++){
    const b=Buffer.alloc(0x1200),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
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
    h(t+28,0xe7fb);h(t+54,0x4718); // Re-enter the installed code, not the DMA sequence.
    [0xe7fd4778,0xe59fc000,0xe12fff1c,dest+Number(!arm)].forEach((v,j)=>w(veneer+4*j,v));
    if(arm){w(src,0xe3a07000|marker);w(src+4,0xe12fff1e);}
    else {h(src,0x2700|marker);h(src+2,0x4770);}
    const prove=x=>api.proveArmStartupBanks(x).filter(p=>p.dma);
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
    fs.writeFileSync(`${dir}/dma-ram-${i}.gba`,b);
    fs.writeFileSync(`${dir}/dma-ram-${i}.expect`,`${dest} ${marker} ${arm?8:4} ${control&65535}\n`);
}
