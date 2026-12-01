"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../crt-resource-audit"),ROM=0x08000000;
const [dir]=process.argv.slice(2);
for(const [id,entry,source,dest,relative,ie] of [
    [0,0x240,0x680,0x02003400,0x18,0x125],
    [1,0x2e0,0xa10,0x03001720,0x24,0x196],
]){
    const b=Buffer.alloc(0x1200),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const table=entry+0x80,pool=entry+0xb0,sink=0x02019010+id*4,length=0x130+4*id;
    const literalArm=(p,r,i,v)=>{const at=pool+4*i;w(p,0xe59f0000|(r<<12)|(at-p-8));w(at,v);};
    w(0,0xea000000|((entry-8)>>2));b[0xb2]=0x96;
    [0xe28f4078,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb].forEach((v,i)=>w(entry+4*i,v));
    w(entry+20,0xe3a04071);w(entry+24,0xe3a06059);
    literalArm(entry+28,2,0,dest+1);w(entry+32,0xe1a0e00f);w(entry+36,0xe12fff12);
    literalArm(entry+40,2,1,sink);w(entry+44,0xe5820000);w(entry+48,0xeafffffe);
    [ROM+source,dest,0x84000000|(length>>>2),0,0,0].forEach((v,i)=>w(table+4*i,v));

    // Generate a standalone detector with two synthetic return contexts;
    // offsets are relative to the probe, never to the linked GBA title.
    const p=source+relative;
    const mov=(d,s)=>0x4600|((d&8)<<4)|(s<<3)|(d&7),imm=(d,v)=>0x2000|(d<<8)|v,
        cmp=(a,b)=>0x4280|(b<<3)|a,shl=(d,s,n)=>(n<<6)|(s<<3)|d,
        ld=(d,s)=>0x6800|(s<<3)|d,dst=(r,s)=>0x8000|(s<<3)|r,nop=mov(8,8);
    const put=(i,...ops)=>ops.forEach((n,j)=>h(p+i+2*j,n)),
        cond=(x,y,k)=>put(x,0xd000|(k<<8)|((y-x-4)>>1&255)),
        branch=(x,y)=>put(x,0xe000|((y-x-4)>>1&2047));
    const ref=(x,r,v,j)=>{
        const at=((p+0xc3)&~3)+id*4+j*4;
        h(p+x,0x4800|(r<<8)|((at-((p+x+4)&~3))/4));w(at,v);
    };
    [0xb5f8,mov(14,9),mov(7,8),0xb580].forEach((v,i)=>h(source+2*i,v));
    h(source+8,0xe000|((relative-12)>>1&2047));
    put(-12,0xbcc0,mov(9,7),mov(8,6),0xbcf8,0xbc02,0x4708);
    ref(0,7,0x04000200,0);
    put(2,0x883a,imm(0,1),shl(3,2,0),0x4383,dst(3,7),imm(3,128),imm(1,255),shl(3,3,20),
        ld(4,3),dst(1,3),nop,imm(5,0x90),dst(5,3),nop,ld(6,3),dst(1,3),nop,cmp(4,6));
    cond(0x26,0x52,0);ref(0x28,4,ROM+0x58,1);
    put(0x2a,0x3d4e,dst(5,4),nop,imm(6,0x96));ref(0x32,5,ROM+0xb2,2);
    put(0x34,0x782d,dst(6,4),nop,dst(1,3),nop,dst(2,7),cmp(5,6));
    cond(0x42,-12,0);put(0x44,0x3003);branch(0x46,-12);
    put(0x48,imm(3,93),imm(2,1),0x54e2,imm(0,0));branch(0x50,-12);
    put(0x52,imm(1,240),mov(9,1),dst(1,3),nop,imm(6,0xa9));ref(0x5c,0,ROM+0xaaa,3);
    put(0x5e,dst(6,0),nop);ref(0x62,1,ROM+0x554,4);
    put(0x64,0x3e53,mov(8,1),dst(6,1),nop,dst(5,0),nop,mov(1,9),ld(6,3),dst(1,3),nop,cmp(4,6));
    cond(0x7a,0xa4,1);
    put(0x7c,dst(1,3),nop,imm(6,0xaa),dst(6,0),nop,mov(1,8),0x3e55,dst(6,1),nop,dst(5,0),nop,mov(1,9),
        ld(0,3),dst(1,3),nop,dst(2,7),cmp(4,0));
    cond(0x9e,0x4e,0);put(0xa0,imm(0,3));branch(0xa2,-12);
    put(0xa4,imm(0,2),dst(2,7));branch(0xa8,-12);

    const bankApi=r=>api.closedPlans(r,true).flatMap(x=>x.rows.flatMap(row=>row.bank?[row.bank]:[]));
    const banks=bankApi(b),proof=api.normalGamePakProbe(b,banks),run=dest+relative;
    assert.equal(banks.length,1);assert.equal(proof.sites.size,4);
    assert.deepEqual(proof.plans,[{address:run,boot:ROM+entry,reads:[0x12,0x1e,0x72,0x94].map(x=>run+x),model:"immutable"}]);
    assert.equal(api.normalGamePakProbe(b,[]).sites.size,0);
    assert.equal(api.normalGamePakProbe(b,[{...banks[0],instructions:banks[0].instructions.filter(i=>i.offset!==relative+0x1e)}]).sites.size,0);
    for(const fail of [
        m=>m.writeUInt16LE(imm(5,0x91),p+0x18),                    // unknown command
        m=>m.writeUInt16LE(ld(6,4),p+0x1e),                       // different live address
        m=>m.writeUInt16LE(cmp(5,6),p+0x24),                      // value used differently
        m=>m.writeUInt16LE(0xd012,p+0x26),                         // jump no longer proved
        m=>m.writeUInt16LE(dst(3,7),p+0x9a),                       // not restoring original IE
        m=>m.writeUInt32LE(0x08000058,((p+0xc3)&~3)+id*4),          // changed MMIO destination
        m=>m.writeUInt32LE((0xeb000000|((entry-8)>>2))>>>0,0),             // not an unconditional ARM B
    ]){const bad=Buffer.from(b);fail(bad);assert.equal(api.normalGamePakProbe(bad,bankApi(bad)).sites.size,0);}
    fs.writeFileSync(`${dir}/normal-cart-${id}.gba`,b);
    fs.writeFileSync(`${dir}/normal-cart-${id}.expect`,[sink,ie,run+0x12,ROM+entry,0].join(" ")+"\n");
    if(id===1){
        h(p+0x18,imm(5,0x91)); // still executable, but no longer a supported detector.
        fs.writeFileSync(`${dir}/normal-cart-reject.gba`,b);
        fs.writeFileSync(`${dir}/normal-cart-reject.expect`,[sink,ie,run+0x12,ROM+entry,1].join(" ")+"\n");
    }
}
console.log("PASS two independently linked immutable Game Pak detector corridors, fourteen mutated shapes and missing bank proof");
