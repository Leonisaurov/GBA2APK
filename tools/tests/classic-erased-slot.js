"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,
    probe=require("../crt-resource-audit").classicErasedSlotProbe;
const [dir]=process.argv.slice(2);
for(const [id,mib,head,main,reserve,magic] of [
    [0,4,0x240,0x330,0x40000,0x65e291a0],
    [1,8,0x2b0,0x3b2,0x20000,0x39ac7504],
]){
    const b=Buffer.alloc(mib*0x100000),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const obj=0x02004800+id*0x80,p=main+8,done=p+76,refs=(main+0x124)&~3,store=(p+0x8c)&~1;
    b.fill(0xff,0x310000);w(0,0xea000000|((head-8)>>2));b[0xb2]=0x96;
    w(head,0xe59fc000);w(head+4,0xe12fff1c);w(head+8,ROM+main+1);
    const lit=(at,r,s,value)=>{assert.equal((s-((at+4)&~3))&3,0);h(at,0x4800|(r<<8)|((s-((at+4)&~3))>>>2));w(s,value);};
    const seq=(p,...os)=>os.forEach((v,i)=>h(p+2*i,v)),
        jump=(a,z)=>h(a,0xe000|(((z-a-4)>>1)&2047));
    lit(main,0,refs,obj);h(main+2,0x4682);jump(main+4,p); // preserve the destination object in R10
    const tails=[store-4,store+0x24,store+0x3c,store+0x58],addresses=[];
    for(let i=0;i<4;i++){
        const addr=ROM+(0x400000<<i)-reserve,t=tails[i];
        addresses.push(addr);
        let offset=addr-ROM,k=0;while((offset&3)===0&&offset>255){offset>>>=1;k++;}
        while(offset>255&&!(offset&1)){offset>>>=1;k++;}
        assert.ok(offset<=255);
        seq(t,0x2100|offset,(k<<6)|9);
        if(i)jump(t+4,store);
        if(i===0){
            lit(p,2,refs+4,addr);lit(p+2,3,refs+8,magic);
            seq(p+4,0x6811,0x4299,0xd100);jump(p+10,t);h(p+12,0x6811);
            lit(p+14,2,refs+12,magic+1);seq(p+16,0x4291,0xd100);jump(p+20,t);
        }else{
            const q=p+22+18*(i-1);
            lit(q,1,refs+12+4*i,addr);
            seq(q+2,0x6808,0x4298,0xd100);jump(q+8,t);
            seq(q+10,i===3?0x680b:0x6809,i===3?0x4293:0x4291,0xd100);jump(q+16,t);
        }
    }
    h(done,0xe7fe);
    seq(store,0x4653,0x6459);jump(store+4,done);
    const reads=[p+4,p+12];for(let i=0;i<3;i++)reads.push(p+24+18*i,p+32+18*i);
    const result=probe(b);
    assert.equal(result.sites.size,8);
    assert.deepEqual(result.plans,[{address:ROM+p,reads:reads.map(q=>ROM+q),reservedBytes:reserve,romBytes:b.length,offsets:addresses.map(x=>x-ROM)}]);
    // Independent ordinary cartridge oracle, using the external 16-bit
    // address/data bus lanes plus the file extent. In-range reads keep data.
    const expect=(x,addr)=>addr-ROM+4<=x.length?x.readUInt32LE(addr-ROM):
        ((((addr+2)/2)%65536)*65536+((addr/2)%65536))>>>0;
    const accepted=values=>values.findIndex(x=>x===magic||x===magic+1);
    assert.equal(accepted(addresses.map(a=>expect(b,a))),-1);
    for(let i=0;i<8;i++){
        const n=i>>>1;assert.equal(result.sites.get(ROM+reads[i]).assignment.match(/0x([a-f0-9]+)/)[1],
            expect(b,addresses[n]).toString(16));
    }
    for(const mutate of [
        x=>x.writeUInt16LE(0x4291,p+6),                      // wrong first comparison
        x=>x.writeUInt16LE(0xd101,p+8),                      // changed short branch
        x=>x.writeUInt16LE(0xe000,p+20),                     // second tag not same suffix consumer
        x=>x.writeUInt32LE(magic+2,refs+12),                 // tags not a successive version pair
        x=>x.writeUInt32LE(addresses[1]+4,refs+16),           // different physical geometry
        x=>x.writeUInt16LE(0x6499,store+2),                  // wrong record field
        x=>x.writeUInt8(0,b.length-1),                       // tail no longer fully erased
        x=>x.writeUInt32LE(magic,addresses[0]-ROM),           // active archive is not an erased slot
    ]){
        const x=Buffer.from(b);mutate(x);assert.equal(probe(x).sites.size,0);
    }
    const nonPower=b.subarray(0,b.length-16);
    assert.equal(probe(nonPower).sites.size,0);
    for(let i=0;i<addresses.length&&addresses[i]-ROM+4<=b.length;i++)
        for(const tag of [magic,magic+1,magic-1]){
            const x=Buffer.from(b);x.writeUInt32LE(tag,addresses[i]-ROM);
            assert.equal(accepted(addresses.map(a=>expect(x,a))),tag<magic?-1:i);
            assert.equal(probe(x).sites.size,0);
        }
    fs.writeFileSync(`${dir}/classic-erased-${id}.gba`,b);
    fs.writeFileSync(`${dir}/classic-erased-${id}.expect`,[obj,ROM+p,addresses[0],magic,expect(b,addresses[3]),0].join(" ")+"\n");
    if(id===0){
        w(addresses[0]-ROM,magic);
        fs.writeFileSync(`${dir}/classic-erased-active.gba`,b);
        fs.writeFileSync(`${dir}/classic-erased-active.expect`,[obj,ROM+p,addresses[0],magic,0,1].join(" ")+"\n");
    }
}
console.log("PASS two classic erased-slot layouts, immutable bus oracle and rejection of typed active/custom slots");
