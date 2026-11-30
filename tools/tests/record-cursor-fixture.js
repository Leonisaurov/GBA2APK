"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),dir=process.argv[2],
    find=require("../record-cursor-lowering").find, BASE=0x08000000;
for(const [caseId,[start,table,count,cursor,left,regs,addressArithmetic]] of [
    [0x300,0x800,65,11,12,[0,1,3]],
    [0x480,0x1200,97,8,10,[0,2,5,6]],
    [0x750,0x600,0,7,9,[1,2]],
    [0x774,0x914,33,11,12,[2,7],true]
].entries()){
    const b=Buffer.alloc(8192),w=(a,v)=>b.writeUInt32LE(v>>>0,a);
    const code=(p,to,cond)=>w(p,(cond<<28)|0x0a000000|(((to-p-8)>>2)&0xffffff));
    const pool=start+0x70;
    code(0,addressArithmetic?start-8:start,14);b[0xb2]=0x96;
    if(addressArithmetic){
        w(start-8,0xe3a00000|(cursor<<12)|(table&255));
        w(start-4,0xe3800000|(cursor<<16)|(cursor<<12)|((table>>>8)&255)|0x0c00);
        // ORR #0x08000000 (imm8=2 rotated right by six bits).
        w(start,0xe3800302|(cursor<<16)|(cursor<<12));
    }else w(start,0xe59f0000|(cursor<<12)|(pool-start-8));
    w(start+4,0xe4900004|(cursor<<16)|(left<<12));
    w(start+8,0xe3500000|(left<<16));
    code(start+12,start+28+regs.length*4,0);
    const mask=regs.reduce((r,x)=>r|(1<<x),0);
    w(start+16,0xe8b00000|(cursor<<16)|mask);
    regs.forEach((r,i)=>w(start+20+4*i,0xe0844000|r)); // add r4,r4,r
    const tail=start+20+4*regs.length;
    w(tail,0xe2500001|(left<<16)|(left<<12));
    code(tail+4,start+16,1);
    code(tail+8,tail+8,14);
    w(pool,BASE+table);w(table,count);
    let sum=0;
    for(let i=0;i<count;i++)for(let j=0;j<regs.length;j++){
        const val=((i*17+j*31+1)*(j+5))^(i%7===0?0x80000000:0x44000000);
        sum=(sum+val)|0;
        w(table+4+4*(i*regs.length+j),val);
    }
    const expected=[start,tail+8,table,count,cursor,left,regs.length,sum>>>0];
    const proof=find(b);
    assert.equal(proof.length,1);
    assert.equal(proof[0].count,count);
    for(const [off,v] of [[start+4,b.readUInt32LE(start+4)^4],[start+8,b.readUInt32LE(start+8)^1],
        [start+16,b.readUInt32LE(start+16)|(1<<cursor)],[start+20,0xe1a0f00e],
        [tail,0xe2400001|(left<<16)|(left<<12)],[tail+4,b.readUInt32LE(tail+4)+1],[table,4097],
        ...(addressArithmetic?[[start-4,b.readUInt32LE(start-4)^(1<<16)],[start-8,0xe1a00000]]:
            [[pool,BASE+table+1],[pool,BASE+start]])]){
        const copy=Buffer.from(b);copy.writeUInt32LE(v>>>0,off);
        assert.deepEqual(find(copy),[],`mutation 0x${off.toString(16)}`);
    }
    fs.writeFileSync(dir+"/records-"+caseId+".gba",b);
    fs.writeFileSync(dir+"/records-"+caseId+".expect",expected.map(n=>n.toString(16)).join(" ")+"\n");
}
