"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),{prepareSramMedia}=require("../save-section-layout");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,writer,init,vtable,base] of [[0,0x280,0x3b0,0x610,0x690],[1,0x32a,0x52c,0x790,0x820]]){
    const b=Buffer.alloc(0x1000),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const seq=(p,a)=>a.forEach((v,i)=>h(p+2*i,v));
    const leaf=init+0x30,drop=init+0x50,read=init+0x72,compare=init+0xa2,prep=init+0xc4,write=init+0xea;
    const slot=(leaf+16)&~3,owner=init+0x10,pool=(owner+0x1d)&~3;
    const lit=(p,r,a,v)=>{h(p,0x4800|r<<8|((a-((p+4)&~3))/4));w(a,v);};
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+writer+1);
    w(0x20c,ROM+writer+21);
    seq(writer-6,[0x7729,0x980c,0x000c]);
    seq(writer,[0x6901,0x680b,0x684a,0x201f,0x4018,0x4082,0xd04d,0x341d,0x42a2,0xd34a,
        0x7a49,0x2900,0xd01a,0x9905,0x43c9,0x4081,0x43ca,0x18a2,0x400a,0x40c2,0x9b0c,0x6898,0x68d9,0x6989,0x910b]);
    // Slot values differ in placement, not in their verified SRAM method ABI.
    [drop+1,0,1,leaf+1,read+1,compare+1,prep+1,write+1]
        .forEach((v,i)=>w(vtable+4*i,i===1||i===2?v:ROM+v));
    seq(owner+2,[0x9c46,0x60ac,0x60e8,0x002e]);lit(owner,0,pool,ROM+vtable);
    seq(leaf,[0x2100,0x7001,0,0x6041,0x4770]);lit(leaf+4,1,slot,ROM+base);
    seq(drop,[0x4770]);seq(prep,[0x2006,0x4770]);seq(write,[0xb5b0,0xaf02,0x185c,0x2003,0x428c]);
    seq(read,[0xb5b0,0xaf02,0x185c,0x2003,0x428c]);seq(compare,[0x4770]);
    w(base,0);w(base+4,32768);w(base+8,0);
    const thunk=writer+0x100,branch=(p,t)=>{const d=t-p-4;seq(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    h(writer+88,0xd800);
    seq(writer+90,[0x9a0c,0x6890,0x68d1,0x69ce,0x9200,0x2100,0x231d,0x002a]);
    h(thunk,0x4730);branch(writer+106,thunk);
    w(0x210,ROM+writer+91);
    // Both alternate roots are now discoverable even if the simulated
    // game never branches to them in this small test.
    const {sites,targets}=prepareSramMedia(b);
    assert.deepEqual([...sites.keys()],[ROM+writer+2,ROM+writer+4,ROM+writer+20,ROM+writer+96]);
    assert.deepEqual(targets.get(ROM+writer+96),[ROM+write+1]);
    const badThunk=Buffer.from(b);badThunk.writeUInt16LE(0x4720,thunk);
    assert.equal(prepareSramMedia(badThunk).sites.has(ROM+writer+96),false);
    assert.match(sites.get(ROM+writer+20),/g\.rb\(R\[1\]\+9\)/);
    for(const [at,value,width] of [[base,12,4],[base+4,8192,4],[base+8,256,4],[slot,ROM+base+2,4],
        [vtable+12,ROM+leaf,4],[vtable+8,2,4],[write+8,0x428d,2],[owner+6,0x60e9,2],
        [writer+4,0x684b,2],[writer+20,0x7a89,2]]){
        const x=Buffer.from(b);
        if(width===4)x.writeUInt32LE(value,at);else x.writeUInt16LE(value,at);
        assert.equal(prepareSramMedia(x).sites.size,0);
    }
    fs.writeFileSync(`${dir}/managed-sram-${id}.gba`,b);
    fs.writeFileSync(`${dir}/managed-sram-${id}.expect`,[ROM+writer+1,ROM+base,ROM+writer+91,ROM+vtable,ROM+write+1].join(" ")+"\n");
}
console.log("PASS two relocated managed SRAM descriptors, writer ABI and 20 refusing mutations");
