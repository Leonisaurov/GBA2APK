"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../dma-arm-bank");
const [dir]=process.argv.slice(2),ROM=0x08000000,IWRAM=0x03000000;
for(const [id,caller,init,producer,bank,bias,bytes] of [
    [0,0x280,0x380,0x540,0x700,0x50,68],[1,0x2a0,0x410,0x5a0,0x7c0,0x64,76]]){
    const b=Buffer.alloc(0xc00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const ops=(p,arr)=>arr.forEach((word,i)=>h(p+2*i,word));
    const bl=(p,to)=>{const dx=to-p-4;h(p,0xf000|((dx>>12)&2047));h(p+2,0xf800|((dx>>1)&2047));};
    const lit=(p,reg,at,v)=>{h(p,0x4800|(reg<<8)|((at-((p+4)&~3))/4));w(at,v);};
    const tbl=IWRAM+0x100+id*0x400,tbl2=tbl+32,anchor=tbl+64,hook=tbl+128,msg=tbl+160;
    const root=IWRAM+0x1800+id*0x900,raised=0x180+4*id,stride=24+4*id,dest=root+raised+4*stride+bias;
    const command=0x7213a082+id,marker=0x56+id,ctl=(0x80000000|bytes/2)>>>0;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+caller+1);w(0x20c,ROM+0x260);
    w(0x260,0xe3a0a000|marker);w(0x264,0xe12fff1e);
    ops(caller,[0xb510,0,0,0,0x1c22,0x2301,0,0,0x6823,0,0,0x2773,0xe7fe,0x4718]);
    lit(caller+2,0,caller+0x30,root);
    lit(caller+4,1,caller+0x34,0x600);
    lit(caller+6,4,caller+0x38,hook);
    bl(caller+12,init);bl(caller+18,caller+26);
    ops(init,[0xb5f0,0x1c04,0x4694,0x1c1f,0,0,0x6013,0xe029]);
    lit(init+8,2,init+0xc0,tbl2);lit(init+10,3,init+0xc4,root);
    const q=init+0x64;
    ops(q,[0,0x2300|raised/4,0x009b,0x18e0,0x6008,0x2501,0x1c16,0x1c0c,0x00aa,0x1993,
        0x1e69,0x0089,0x1988,0x6800,0x3000|stride,0x6018,0x1912,0x1909,0x6808,0x3000|stride,0x6010,0x1c68,
        0x0400,0x0c05,0x2d03,0xd9ed,0,0x6801,0x31dc,0,0x68e0,0x3000|stride,0x6008,0x4661,0x1c3a,
        0,0,0xbcf0,0xbc01,0x4700]);
    lit(q,1,init+0xc8,tbl);lit(q+52,0,init+0xcc,initPtr());lit(q+58,4,init+0xd0,tbl);
    function initPtr(){return tbl+0x28;}
    bl(init+0xaa,producer);
    ops(producer,[0xb510,0x1c03,0x0612,0x0e12,0x2a01,0xd117,0x1c1a,0x3200|bias,0x600a,
        0,0,0x6008,0x604a,0,0x6088,0x6888,0,0,0x1898,0xe00e]);
    ops(producer+0x3c,[0,0x6008,0,0x1c18,0x3000|bias,0x6008,0xbc10,0xbc01,0x4700]);
    for(const [d,reg,pool,val] of [[0x12,1,0x28,0x040000d4],[0x14,0,0x2c,ROM+bank],
        [0x1a,0,0x30,ctl],[0x20,1,0x34,anchor],[0x22,2,0x38,bias+bytes],
        [0x3c,0,0x60,ROM+bank],[0x40,1,0x64,anchor]])lit(producer+d,reg,producer+pool,val);
    const anchorLit=bytes-12,cmdLit=bytes-8,veneer=bytes-4;
    [0xe92d4000,0xe59f1000|(anchorLit-12),0xe5912024,0xe59f3000|(cmdLit-20),0xe5823000,
        0xe5910004,0xeb000000|((veneer-32)/4)].forEach((v,i)=>w(bank+4*i,v));
    for(let i=28;i<anchorLit-8;i+=4)w(bank+i,0xe1a00000);
    w(bank+anchorLit-8,0xe49de004);w(bank+anchorLit-4,0xe12fff1e);
    w(bank+anchorLit,anchor);w(bank+cmdLit,command);w(bank+veneer,0xe12fff10);
    const inspect=api.inspect(b,producer+0x1c);
    assert.ok(inspect);assert.equal(inspect.bytes,bytes);
    assert.deepEqual(api.destinations(b,inspect),[{dest,links:[ROM+init+0xaf]}]);
    const p=api.prepare(b).plans;
    assert.equal(p.length,1);assert.equal(p[0].dest,dest);
    assert.equal(p[0].instructions.length,(bytes-8)/4);
    assert.equal(p[0].veneers[0],veneer);
    for(const mutation of [
        x=>x.writeUInt32LE((ctl^0x4000000)>>>0,producer+0x30),x=>x.writeUInt16LE(0x608a,producer+0x1c),
        x=>x.writeUInt32LE(8,caller+0x34),x=>x.writeUInt32LE(0x04001000,caller+0x30),
        x=>x.writeUInt16LE(0x2d02,q+48),x=>x.writeUInt16LE(0x3004,q+62),
        x=>x.writeUInt32LE((0xea000000|((veneer-32)/4))>>>0,bank+24),
        x=>x.writeUInt32LE(0xe12fff13,bank+veneer),x=>x.writeUInt32LE(0xe5823004,bank+16),
        x=>x.writeUInt32LE(0xe12fff1e,bank+4)]){
        const bad=Buffer.from(b);mutation(bad);assert.equal(api.prepare(bad).plans.length,0);
    }
    fs.writeFileSync(`${dir}/dma-arm-${id}.gba`,b);
    fs.writeFileSync(`${dir}/dma-arm-${id}.expect`,[dest,bytes,ROM+bank,anchor,msg,command|0,marker,initPtr(),
        ROM+init+0xaf,ctl|0,anchorLit,cmdLit].join(" ")+"\n");
}
console.log("PASS two ARM DMA banks, proven origins and 20 rejecting mutations");
