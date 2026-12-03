"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{collect,describe}=require("../thumb-gnu-startup-copy");
function fixture(shift=0){
    const b=Buffer.alloc(2048),w=(p,v)=>b.writeUInt32LE(v>>>0,p+shift);
    b.writeUInt32LE((0xea000000|((0xc0+shift-8)/4))>>>0,0);b[0xb2]=0x96;
    [
        0xea000006,0,0,0,0,0,0,0,
        0xe3a00301,0xe5800208,0xe3a00012,0xe129f000,0xe59fd0b8,
        0xe3a0001f,0xe129f000,0xe59fd0b0,0xe28f0001,0xe12fff10,
    ].forEach((v,i)=>w(0xc0+4*i,v));
    [
        0x482b,0x0140,0xd20b,0x4678,0x0140,0xd30d,0x2202,0x0612,0x4b28,0x1a9b,0x1c16,0x0091,
        0xf000,0xf83c,0x4730,0x2140,0x0309,0x01c8,0xf000,0xf82b,0x4823,0x4924,0x1a09,0xf000,
        0xf826,0x4823,0x4923,0x1a09,0xf000,0xf821,0x4922,0x4a23,0x4c23,0xf000,0xf826,
        0x4923,0x4a23,0x4c24,0xf000,0xf821,0x4a23,0x4924,0x1a53,0xd002,0x4a23,0xf000,
        0xf81b,0x4923,0x4a23,0x4c24,0xf000,0xf815,0xe7fe,0x46c0,0x46c0,0x46c0,0x46c0,
        0x46c0,0x46c0,0x46c0,0x46c0,0x46c0,0x46c0,
        0x2203,0x1889,0x4391,0xd003,0x2200,0xc004,0x3904,0xd1fc,0x4770,0x4718,0x1aa3,
        0x2003,0x181b,0x4383,0xd003,0xc901,0xc201,0x3b04,0xd1fb,0x4770,0x46c0
    ].forEach((v,i)=>b.writeUInt16LE(v,0x108+shift+2*i));
    const src=0x08000404+shift;
    [0x03007fa0,0x03007f00,0x08000000,0x02000000,
        0x03000000,0x030000c0,0x02000000,0x02000000,
        src,0x030000c0,0x030000d0,src,
        0x02000010,0x02000020,src+16,src+16,
        0x030000d0,src+16,0x02000000,0x02000000
    ].forEach((v,i)=>w(0x1b0+4*i,v));
    [0x99999999,0,0x12345678,0x80000001,0x87654321,0x88888888]
        .forEach((v,i)=>w(0x400+4*i,v));
    return b;
}
const words=[0,0x12345678,0x80000001,0x87654321];
for(const shift of [0,0x40]){
    const b=fixture(shift),plans=collect(b);
    assert.equal(plans.length,2);
    assert.deepEqual(plans.map(p=>[p.site,p.src,p.dst,p.end,p.words]),[
        [0x080001a4+shift,0x08000404+shift,0x030000c0,0x030000d0,words],
        [0x080001a4+shift,0x08000404+shift,0x02000010,0x02000020,words]]);
    for(const [p,v,size] of [
        [0x14c,0xf825,2],[0x1a6,0xc301,2],[0x1d0,0x08000405+shift,4],
        [0x1d4,0x03007ffc,4],[0x1dc,0x080007fc+shift,4],[0x15e,0xd001,2]
    ]){
        const changed=Buffer.from(b);
        changed.writeUIntLE(v,p+shift,size);
        assert.deepEqual(collect(changed),[]);
    }
}
// Real devkitARM footer has heap publication and a shared BX veneer
// for constructors/main, shifting both helpers by one halfword.
function linkedFixture(shift,bytes){
    const b=Buffer.alloc(0x2800),old=fixture(shift);
    old.copy(b);
    const h=(pc,v)=>b.writeUInt16LE(v,pc+shift),w=(pc,v)=>b.writeUInt32LE(v>>>0,pc+shift);
    old.copy(b,0x188+shift,0x186+shift,0x1ae+shift);
    for(const p of [0x122,0x12e,0x138,0x142,0x14c,0x156,0x164,0x16e])
        h(p,b.readUInt16LE(p+shift)+1);
    [0x4923,0x4824,0x6008,0x4b24,0xf000,0xf80f,0x2000,0x2100,0x4b22,0xf000,0xf80a,0xdf00]
        .forEach((v,k)=>h(0x170+2*k,v));
    const src=0x08000500+shift;
    [0x03000624,0x02040000,0x08000301+shift,0x08000341+shift]
        .forEach((v,j)=>w(0x200+4*j,v));
    [src+16,0x03000628,0x03000628+bytes,src,0x03000000,0x03000010,
        src+16+bytes,src+16+bytes,0x03000628+bytes,src+16+bytes,0x02000000,0x02000000]
        .forEach((v,j)=>w(0x1d0+4*j,v));
    // An ARM word and Thumb targets appear in different sections, but
    // even this compiler-owned layout does not automatically type them.
    w(0x500,0xe12fff1e);w(0x510,0x08000301+shift);w(0x514,0x08000341+shift);
    return b;
}
for(const [shift,bytes] of [[0,0x17f4],[0x60,0x1200]]){
    const b=linkedFixture(shift,bytes),rows=describe(b);
    assert.deepEqual(rows.map(r=>[r.section,r.bytes,r.site,r.link]),[
        ["data",bytes,0x080001a6+shift,0x0800014f+shift],
        ["iwram",16,0x080001a6+shift,0x08000159+shift],
        ["ewram",0,0x080001a6+shift,0x08000171+shift]]);
    assert.deepEqual(collect(b),[],"mixed/unclassified data and code must not get a read lease");
    for(const [p,value,width] of [[0x174,0x6009,2],[0x17a,0xf810,2],[0x186,0xdf01,2],
        [0x1a6,0xc905,2],[0x1d0,0x08000512+shift,4],[0x1d8,0x03008000,4],
        [0x1dc,0x08000510+shift,4],[0x1e0,0x02000000,4],[0x204,0x07000400,4],
        [0x20c,0x08000301+shift,4]]){
        const changed=Buffer.from(b);changed.writeUIntLE(value,p+shift,width);
        assert.deepEqual(describe(changed),[]);
        assert.deepEqual(collect(changed),[]);
    }
}
assert.deepEqual(collect(linkedFixture(0,64)),[],"new small mixed layout remains fail-closed");
console.log("PASS 2 relocated devkitARM linker layouts, 20 structural negatives, and no mixed-data read lease");
if(process.argv[2])fs.writeFileSync(process.argv[2],fixture());
console.log("PASS relocated dual-destination GNU CRT, bounded words, modified routes/ranges rejected");

const callbacks=require("../thumb-crt-callbacks");
for(const shift of [0,0x60]){
    const b=linkedFixture(shift,0x1200),q=0x300+shift,data=describe(b)[0];
    const h=(p,v)=>b.writeUInt16LE(v,q+p),w=(p,v)=>b.writeUInt32LE(v>>>0,q+p);
    const bl=(p,to)=>{
        const rel=to-p-4;h(p,0xf000|((rel>>12)&2047));h(p+2,0xf800|((rel>>1)&2047));
    };
    const constructor=0x08000301+shift+0x100,pre=0x08000411+shift;
    h(0,0xb570);
    for(const [p,high,low] of [[2,0x4b0f,0x4d0f],[32,0x4b09,0x4d0a]]){
        [high,low,0x1b5e,0x10b6,0x42ab,0xd006,0x2400,0xcd08,0x3401,0,0,0x42a6,0xd8f9]
            .forEach((v,k)=>h(p+2*k,v));
        bl(p+18,80);
    }
    bl(28,0x100);h(58,0xbc70);h(60,0xbc01);h(62,0x4700);h(80,0x4718);
    b.writeUInt16LE(0x4770,(pre&~1)-0x08000000);
    h(0x100,0x4770);
    const dest=data.end-12,src=data.src+dest-data.dst-0x08000000;
    w(64,dest);w(68,dest);w(72,dest+4);w(76,dest);
    b.writeUInt32LE(constructor,src);b.writeUInt32LE(pre,src+4);
    assert.deepEqual(callbacks.collect(b).get(data.site),
        [{source:src+0x08000000,dest,end:data.end,link:data.link,targets:[constructor],fullEnd:true}]);
    const [guard]=callbacks.guard(callbacks.collect(b).get(data.site));
    const test=new Function("R",`return ${guard.condition.replace(/(0x[\da-f]+)u/g,"$1")};`);
    const registers=[];registers[1]=src+0x08000000;registers[2]=dest;registers[3]=12;
    registers[4]=data.end;registers[14]=data.link;
    assert.equal(test(registers),true);
    for(const reg of [1,2,3,4,14]){
        const bad=registers.slice();bad[reg]+=4;
        assert.equal(test(bad),false);
    }
    // Different legal preinit interval and same init entry use separate slots.
    w(64,dest+8);w(68,dest+4);
    assert.deepEqual(callbacks.collect(b).get(data.site).flatMap(p=>p.targets),[pre,constructor]);
    w(64,dest);w(68,dest);
    for(const [pos,value,width] of [[q+56,0xd1f9,2],[q+80,0x4720,2],
        [q+76,data.dst-4,4],[q+72,data.end+4,4],
        [src,data.src|1,4],[src,data.initializer,4],[src,0x02000101,4]]){
        const bad=Buffer.from(b);bad.writeUIntLE(value,pos,width);
        assert.equal(callbacks.collect(bad).has(data.site),false);
    }
    assert.deepEqual(collect(b),[],"a proved slot supplies no other .data word");
}
console.log("PASS paired init-array slot semantics, relocated tuples, and adjacent/mutated slot rejection");

for(const shift of [0,0x60]){
    const b=linkedFixture(shift,0x1200),data=describe(b)[0],q=0x3c0+shift;
    const dst=data.dst+0x80+shift,src=data.src+dst-data.dst;
    [0x4f0f,0x18fb,0x001a,0x685c,0x3a08,0x4294,0xd100,0xe02f,0x2203,
        0x6863,0x68a1,0x4393,0x68e2,0x60ca,0x6091,0x2101,0x18e3,0x685a]
        .forEach((v,i)=>b.writeUInt16LE(v,q+2*i));
    b.writeUInt32LE(dst,q+64);
    for(let i=0;i<258;i++)b.writeUInt32LE(i<2?0:dst+8*((i-2)>>1),src-0x08000000+4*i);
    const plans=collect(b);
    assert.deepEqual(plans,[{site:data.site,link:data.link,src,dst,end:dst+1032,copyEnd:data.end,kind:"newlibMallocBins"}]);
    const cond=require("../thumb-gnu-startup-copy").guard(plans).slice(3).split("){")[0];
    const test=new Function("R",`return ${cond};`);
    function regs(dest){
        const r=[];r[14]=data.link;r[4]=data.end;
        r[2]=dest;r[1]=src+dest-dst;r[3]=data.end-dest;
        return r;
    }
    assert.ok(test(regs(dst)));
    assert.ok(test(regs(dst+1028)));
    for(const offset of [-4,2,1032])assert.equal(test(regs(dst+offset)),false);
    for(const reg of [1,2,3,4,14]){
        const r=regs(dst);r[reg]+=4;assert.equal(test(r),false);
    }
    for(const [p,value,width] of [[q+26,0x60cb,2],[q+14,0xe7ff,2],
        [q+64,dst+4,4],[src-0x08000000+1028,dst,4]]){
        const bad=Buffer.from(b);bad.writeUIntLE(value,p,width);
        assert.deepEqual(collect(bad),[]);
    }
}
console.log("PASS newlib allocator bin formula, two relocated consumers, exact range and malformed/unowned rejection");

for(const shift of [0,0x60]){
    const b=linkedFixture(shift,0x1200),data=describe(b)[0],q=0x380+shift;
    const dst=data.dst+0x80+shift,src=data.src+dst-data.dst,at=src-0x08000000;
    const seq=(at,words)=>words.forEach((v,i)=>b.writeUInt16LE(v,q+at+2*i));
    seq(0,[0xb510,0x4a11,0x8811,0x4b11,0x8051,0x881b,0x43db,0x2000,0x059b,0x0d9b,0x8013,
        0x4a0e,0x8010,0x7950,0x2800,0xd00d,0x8854,0x4059,0x4221,0xd10c,0x7911,0x3901,0x0609,
        0x0e09,0x7111,0xd103,0x7991,0x4023,0x7111,0x8013,0xbc10,0xbc01,0x4700,0x7110,0x8013,0xe7f9]);
    for(const [i,value] of [[0x48,0x03000100],[0x4c,0x04000130],[0x50,dst],
        [0x80,dst],[0x90,dst],[0xa4,dst]])b.writeUInt32LE(value,q+i);
    seq(0x78,[0x4b01,0x881b,0x4018,0x4770]);
    seq(0x84,[0x4b02,0x0580,0x0d80,0x8058,0x4770]);
    seq(0x94,[0x4b03,0x0600,0x0e00,0x7158,0x7199,0x7118,0x4770]);
    b.writeUInt32LE(0x03ff0000,at);b.writeUInt32LE(0x001e3c3c,at+4);
    assert.deepEqual(collect(b),[{site:data.site,link:data.link,src,dst,end:dst+8,
        copyEnd:data.end,kind:"toncRepeat"}]);
    const cond=require("../thumb-gnu-startup-copy").guard(collect(b)).slice(3).split("){")[0];
    const test=new Function("R",`return ${cond};`);
    for(const offset of [-4,0,2,4,8]){
        const r=[];r[14]=data.link;r[4]=data.end;
        r[2]=dst+offset;r[1]=src+offset;r[3]=data.end-r[2];
        assert.equal(test(r),offset===0||offset===4);
    }
    for(const [p,v,n] of [[q+0x4c,0x04000132,4],[q+0x90,dst+4,4],[q+0x9c,0x7198,2],
        [at,0x03ff0001,4],[at+4,0x011e3c3c,4],[at+4,0x001e3c3b,4]]){
        const bad=Buffer.from(b);bad.writeUIntLE(v,p,n);assert.deepEqual(collect(bad),[]);
    }
}
console.log("PASS canonical Tonc key repeat, two relocated associations, and rejection of neighbors or variant fields");

// A known allocator owner in a large *legacy* bundle. The opt-in may
// regenerate that owner, not grant the ordinary raw-word fallback.
for(const shift of [0,0x40]){
    const b=Buffer.alloc(0x2800),w=(p,v)=>b.writeUInt32LE(v>>>0,p+shift);
    fixture(shift).copy(b);
    const rom=0x08000000,dataSrc=rom+0x600+shift,dataDst=0x03006000,dataEnd=dataDst+0x500;
    const codeSrc=rom+0x1000+shift,codeDst=0x03001000,codeEnd=codeDst+0x1400;
    [dataSrc,dataDst,dataEnd,codeSrc,codeDst,codeEnd,codeSrc+0x1400,codeSrc+0x1400,
        0x02000000,codeSrc+0x1400,0x02000000,0x02000000]
        .forEach((v,i)=>w(0x1d0+4*i,v));
    assert.deepEqual(describe(b).map(x=>x.bytes),[0x500,0x1400,0]);
    const options={experimentalOversizeLegacy:true};
    assert.deepEqual(collect(b),[]);
    assert.deepEqual(collect(b,options),[]);
    const p=0x3c0,dst=dataDst+0x40,src=dataSrc+0x40;
    [0x4f0f,0x18fb,0x001a,0x685c,0x3a08,0x4294,0xd100,0xe02f,0x2203,
        0x6863,0x68a1,0x4393,0x68e2,0x60ca,0x6091,0x2101,0x18e3,0x685a]
        .forEach((v,i)=>b.writeUInt16LE(v,p+shift+2*i));
    w(p+64,dst);
    for(let i=0;i<258;i++)b.writeUInt32LE(i<2?0:dst+8*((i-2)>>1),src-rom+4*i);
    assert.deepEqual(collect(b),[]);
    const plans=collect(b,options),row=describe(b)[0];
    assert.deepEqual(plans,[{site:row.site,link:row.link,src,dst,end:dst+1032,copyEnd:dataEnd,kind:"newlibMallocBins"}]);
    // Even a well-formed owner doesn't authorize a colliding copy or bad
    // initializer, and the generated plan contains no raw word array.
    for(const [off,value] of [[0x1dc,dataSrc+0x500-4],[src-rom+1028-shift,0x1234]]){
        const bad=Buffer.from(b);bad.writeUInt32LE(value,off+shift);
        assert.deepEqual(collect(bad,options),[]);
    }
    const small=fixture(shift);
    assert.deepEqual(collect(small,options),collect(small),"ordinary legacy fixture unchanged");
}
console.log("PASS oversized legacy CRT opts into typed owner only, rejects overlap and raw range");
