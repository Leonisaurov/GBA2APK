"use strict";
const assert=require("node:assert/strict"),ROM=0x08000000;
const {armReferenceCopyBody,scopedStringCopies}=require("../bounded-scalar-fields");
function fixture(d){
    const b=Buffer.alloc(0x1800),ctor=0x300+d,site=0x500+d,veneer=0x800+d,
        arm=0xa00+d,ram=0x03001000+d,alloc=0x980+d,src=0xc00+d;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const seq=(p,ops)=>ops.forEach((op,i)=>h(p+2*i,op));
    const bl=(p,t)=>{const v=t-p-4;h(p,0xf000|(v>>12&2047));h(p+2,0xf800|(v>>1&2047));};
    const lit=(p,q)=>h(p,0x4a00|(q-((p+4)&~3))/4);
    const armCode=armReferenceCopyBody(),wrapper=ram+4*(armCode.length-4);
    seq(ctor,[0xb570,0x0006,0x000d,0x1a54,0x2c0f,0xd80e,0x6800,0x2c01,0xd007,0x2c00,0xd112,
        0x2300,0x6074,0x5503,0xbc70,0xbc01,0x4700,0x780b,0x7003,0x6830,0xe7f5,
        0x2380,0x05db,0x429c,0xd20a,0x1c60]);
    bl(ctor+0x34,alloc);seq(ctor+0x38,[0x60b4,0x6030,0x0022,0x0029]);bl(ctor+0x40,veneer);
    seq(ctor+0x44,[0x6830,0xe7e6,0x4801]);bl(ctor+0x4a,alloc+4);
    seq(alloc,[0x4770,0x46c0,0x4770]);
    seq(veneer,[0x4778,0xe7fd]);w(veneer+4,0xe51ff004);w(veneer+8,wrapper);
    armCode.forEach((op,i)=>w(arm+4*i,op));
    const values=["Hi 123","Span Nine","Tail 12345"];
    const p0=site,p1=site+0x40,p2=site+0x80;
    const add=(p,pool,begin,s)=>{bl(p,ctor);w(pool,ROM+begin+s.length);b.write("!"+s+"?\0",begin-1,"ascii");};
    lit(p0-10,p0+0x20);seq(p0-8,[0x2300,0x1f91,0x4668,0x9500]);
    add(p0,p0+0x20,src+1,values[0]);
    lit(p1-24,p1+0x28);seq(p1-22,[0x3bff,0x469c,0x0011,0x4b22,0x4466,0x4668,0x50e6,0x3909,0x2300,0xad02,0x9500]);
    add(p1,p1+0x28,src+25,values[1]);
    lit(p2-12,p2+0x28);seq(p2-10,[0x0011,0x2300,0x4668,0x390a,0x9500]);
    add(p2,p2+0x28,src+49,values[2]);
    const bank={source:ROM+arm,dest:ram,bytes:armCode.length*4,
        instructions:armCode.map((_,i)=>({width:4,thumb:false,offset:4*i}))};
    return {b,ctor,site,veneer,arm,alloc,src,values,bank};
}
for(const d of [0,0x100]){
    const {b,ctor,site,veneer,arm,alloc,src,values,bank}=fixture(d);
    const obtain=(x=b,banks=[bank])=>scopedStringCopies(x,banks).strings;
    const expected=values.map((text,i)=>({address:ROM+src+1+i*24,bytes:text.length,text}));
    assert.deepEqual(obtain(),expected,"only ASCII span, not prefix, neighbor or NUL");
    assert.deepEqual(obtain(b,[]),[],"no typed executable bank");
    assert.deepEqual(obtain(b,[{...bank,instructions:bank.instructions.filter(x=>x.offset!==24)}]),[],
        "one ARM instruction missing from typed bank");
    const word=(x,p,v)=>x.writeUInt32LE(v>>>0,p),half=(x,p,v)=>x.writeUInt16LE(v,p);
    const bads=[
        x=>half(x,ctor+0x22,0x7813), // wrong source byte
        x=>half(x,ctor+0x24,0x7043), // wrong destination STRB
        x=>half(x,ctor+0x1a,0x5502), // terminator value not the proved zero
        x=>word(x,arm+0x40,0xe1a00000), // incomplete ARM copy
        x=>word(x,veneer+8,bank.dest), // not the ARM wrapper entry
    ];
    for(const mutate of bads){const x=Buffer.from(b);mutate(x);assert.deepEqual(obtain(x),[]);}
    let x=Buffer.from(b);x[src+26]=0;
    assert.deepEqual(obtain(x),[expected[0],expected[2]],"embedded NUL is not part of ASCII span");
    x=Buffer.from(b);half(x,site-6,0x1f51);
    assert.deepEqual(obtain(x),expected.slice(1),"changed start/end derivation");
}
console.log("PASS three Thumb span shapes, two relocations, exact text byte counts, and typed nested ARM negatives");
for(let i=0;i<2;i++){
    const {b,veneer,bank,src}=fixture(i*0x100),p=0x700+i*0x100,pool=p+0x40,
        h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v,p),seq=(p,...ops)=>ops.forEach((v,n)=>h(p+2*n,v));
    const text=i===0?" > ":" / ",addr=src+0x90,lp=p-0x6e;
    seq(p-0x9c,0xb5f0,0x464e,0x4657,0x4645,0x46de,0xb5e0,0xb09b,0xab0a,0x9308,0x2300,0xae08,0x7233,0x6073);
    h(lp,0x4b00|((pool-((lp+4)&~3))/4));w(pool,ROM+addr);seq(lp+2,0x4699,0x4653,0x4682);
    const d=(veneer-p-4)>>1;
    seq(p-6,0x1840,0x2203,0x4649,0xf000|((d>>11)&2047),0xf800|(d&2047),0x2200,0x4640,0x6833,0x6077,0x55da);
    b.write(text+"\0",addr,"ascii");
    const pull=x=>scopedStringCopies(x,[bank]).strings.find(q=>q.address===ROM+addr);
    assert.deepEqual(pull(b),{address:ROM+addr,bytes:3,text});
    for(const [at,v] of [[lp+2,0x4698],[p-4,0x2204],[p+12,0x55d9],[addr,0x2061],[addr+2,0x0120]]){
        const c=Buffer.from(b);c.writeUInt16LE(v,at);assert.equal(pull(c),undefined);
    }
}
console.log("PASS exact short-string separator appends and excluded adjacent bytes across two relocations");
for(let i=0;i<2;i++){
    const {b,ctor,bank,src}=fixture(i*0x100),p=0x700+i*0x100,pool=p+0x40,addr=src+0x96;
    const h=(p,v)=>b.writeUInt16LE(v,p),seq=(p,...ops)=>ops.forEach((v,n)=>h(p+2*n,v));
    const bl=(p,q)=>{const d=(q-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(p-20,0x6a62,0x3324,0x429a,0xd018);
    h(p-12,0x4a00|((pool-((p-8)&~3))/4));b.writeUInt32LE(ROM+addr+5,pool);
    seq(p-10,0x2300,0x1f51,0x4668,0xad02,0x9500);bl(p,ctor);
    seq(p+4,0x0020,0x30a9,0x30ff,0x4669);bl(p+12,ctor);
    b.write("Panel\0nearby",addr,"ascii");
    const got=()=>scopedStringCopies(b,[bank]).strings.find(x=>x.address===ROM+addr);
    assert.deepEqual(got(),{address:ROM+addr,bytes:5,text:"Panel"});
    h(p-8,0x1f91);assert.equal(got(),undefined);
}
console.log("PASS exact five-byte stack-backed button labels without reading the NUL");
for(let i=0;i<2;i++){
    const {b,veneer,bank,alloc}=fixture(i*0x100),p=0x1100+i*0x40,form=p-0x15c,pool=p+0x40,addr=0x1300+i*0x80;
    const h=(p,v)=>b.writeUInt16LE(v,p),seq=(p,...ops)=>ops.forEach((v,n)=>h(p+2*n,v));
    const bl=(p,q)=>{const d=(q-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(form,0xb5f0,0x2324,0x4657,0x4682,0x46de,0x464e,0x4645,0x4453,0x469b,0x2300,
        0xb5e0,0x6a46,0xb0a7,0x9311,0x930f,0x930e,0x9310,0xac12,0xad18,0x455e,0xd100);
    seq(p-14,0x6836,0x455e,0xd000,0xe000,0x2238,0x4900|((pool-(p&~3))/4),0x0028);
    b.writeUInt32LE(ROM+addr,pool);bl(p,veneer);
    seq(p+4,0x4653,0x681b,0x4650,0x6c1b);seq(alloc,0x4718);bl(p+12,alloc);
    seq(p+16,0x0006,0x2806,0xd100);
    seq(p+30,0x2201,0x632a,0x2200);seq(p+38,0x636a,0x681b,0x9a0f,0x606a);
    const words=[0,0,0,4,1,2,8,i?192:256,0,0,0,0,0,i];
    words.forEach((v,j)=>b.writeUInt32LE(v,addr+4*j));b.writeUInt32LE(0x7fffffff,addr+56);
    const got=()=>scopedStringCopies(b,[bank]).copies.find(x=>x.source===ROM+addr);
    assert.deepEqual(got()?.words,words);assert.equal(got().destDisp,96);assert.equal(got().returnLink,ROM+p+5);
    b.writeUInt32LE(0x080000c0,addr+20);assert.equal(got(),undefined);
    b.writeUInt32LE(2,addr+20);h(form+36,0xad19);assert.equal(got(),undefined);
}
console.log("PASS exact stack-owned scalar defaults and excluded neighboring record");
for(let i=0;i<2;i++){
    const {b,ctor,bank,src}=fixture(i*0x100),p=0x1000+i*0x40,s=p+0x2dc,ready=src+0xc0,go=ready+8,pool=p+0x100;
    const h=(p,v)=>b.writeUInt16LE(v,p),seq=(p,...ops)=>ops.forEach((v,n)=>h(p+2*n,v));
    const bl=(a,q)=>{const d=(q-a-4)>>1;seq(a,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);b.writeUInt32LE(v,q);};
    lit(p-0xa2,3,pool,ROM+go+6);seq(p-0xa0,0x9304);lit(p-0x9e,3,pool+4,ROM+ready+6);seq(p-0x9c,0x9302);bl(p-0x9a,ctor);
    seq(p-12,0x2300,0x9a02);lit(p-8,1,pool+8,ROM+ready);seq(p-6,0xa810,0xad12,0x9510);bl(p,ctor);
    seq(s-12,0x2300,0x9a04);lit(s-8,1,s+0x50,ROM+go);seq(s-6,0xa810,0xae12,0x9610);bl(s,ctor);
    for(const at of [p,s])seq(at+4,0x4643,0x2107,0x17da,0x17fb,0x400a,0x4019,0x4442,0x19c9);
    const text=["LISTO?","  VA  "];
    b.write(text[0]+"\0",ready);b.write(text[1]+"\0",go);
    const pick=x=>scopedStringCopies(x,[bank]).strings.filter(x=>x.address===ROM+ready||x.address===ROM+go);
    assert.deepEqual(pick(b),[ready,go].map((a,j)=>({address:ROM+a,bytes:6,text:text[j]})));
    b[ready+6]=0x7f;assert.equal(pick(b).length,2); // copy writes its own terminator
    const wrongEnd=Buffer.from(b);wrongEnd.writeUInt32LE(ROM+ready+7,pool+4);
    assert.deepEqual(pick(wrongEnd),[{address:ROM+go,bytes:6,text:text[1]}]);
    h(p-0xa0,0x9305);assert.equal(pick(b).length,0);
}
console.log("PASS both relocated six-byte countdown labels and their exact stack-bound extents");
