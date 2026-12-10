"use strict";
const assert=require("node:assert/strict"), proof=require("../starter-origin-version");
const R=0x08000000;
function fixture(i){
    const m=k=>R+k+i,rom=Buffer.alloc(0x6000);
    const [base,record,wrapper,award,create,box,setter,table,leaf,endLeaf,getter,version,checksum,encrypt,decrypt]=
        [0x200,0x600,0x680,0x780,0x880,0xa00,0xe00,0x1000,0x1400,0x1500,0x1600,0x1900,0x1a00,0x1a20,0x1a40].map(m);
    const b=(p,v)=>rom.writeUInt8(v,p-R),h=(p,v)=>rom.writeUInt16LE(v,p-R),w=(p,v)=>rom.writeUInt32LE(v,p-R);
    const hs=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v));
    const bl=(p,to)=>{const d=to-p-4;hs(p,0xf000|(d>>12&2047),0xf800|(d>>1&2047));};
    const lit=(p,r,at,v)=>{h(p,0x4800|r<<8|(at-((p+4)&~3))/4);w(at,v);};
    b(record,20);b(record+3,5);w(base+4*20,wrapper|1);
    hs(wrapper,0xb570,0x464e,0x4645,0xb460,0xb082);bl(wrapper+96,award);
    hs(award,0xb5f0,0x4647,0xb480,0xb085);bl(award+54,create);
    hs(create,0xb5f0,0x4647,0xb480,0xb087);bl(create+66,box);
    hs(box,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088,0x1c07);
    const from=box+0x184;
    hs(from-10,0x1c38,0x2124,0xaa04);bl(from-4,setter);
    lit(from,2,box+0x200,version);hs(from+2,0x1c38,0x2125);bl(from+6,setter);
    hs(from+10,0x2004,0x9006,0x1c38,0x2126,0x464a);bl(from+20,setter);
    hs(setter,0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x1c07,0x468a,0x1c14);
    hs(setter+64,0x1c06,0x6839,0x1c38,0x2203);bl(setter+72,getter);h(setter+76,0x1c05);
    bl(setter+80,decrypt);bl(setter+86,checksum);bl(setter+122,encrypt);
    hs(setter+128,0x4650,0x2850,0xd900,0xe2c0,0x0080);lit(setter+138,1,setter+148,table);
    hs(setter+140,0x1840,0x6800,0x4687);w(table+37*4,leaf);
    hs(getter,0xb570,0x1c05,0x1c08,0x0612,0x0e14,0x2600,0x2118);bl(getter+14,decrypt);
    hs(getter+18,0x2817,0xd900,0xe143,0x0080);
    hs(leaf,0x7821,0x200f,0x4001,0x01c9,0x886a);lit(leaf+10,0,leaf+24,0xfffff87f);
    hs(leaf+12,0x4010,0x4308,0x8068);h(leaf+18,0xe000|((endLeaf-leaf-22)/2));
    hs(endLeaf,0x4650,0x280a,0xdd06,0x1c38);bl(endLeaf+8,checksum);
    hs(endLeaf+12,0x83b8,0x1c38);bl(endLeaf+16,encrypt);
    hs(endLeaf+20,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700);
    const value=i===0?4:9;b(version,value);
    const give={base,end:base+512,offset:record,frontier:record+15,kind:"starter-give-native",native:{create,box,give:award},
        records:[{offset:record,opcode:20,kind:"give-native-party-creature",target:wrapper|1,operands:[0x4002,5]}]};
    return {rom,give,b,h,w,leaf,endLeaf,version,value,getter,bl,from,table};
}
for(const i of [0,0x444]){
    const x=fixture(i),get=(give=x.give,fence)=>proof.discover(x.rom,{give},fence),q=get();
    assert.equal(q?.value,x.value);assert.equal(q.site,x.leaf);assert.equal(q.lr,(x.getter+18)|1);
    assert.deepEqual([...proof.sites(q)],[[x.leaf,"R[1]=NativeStarterOriginVersion.read(g);"]]);
    const s=proof.source(q), fn=new Function("g",s.slice(s.indexOf("{int[] r=g.R;")+1,s.indexOf("return g.rb(p);")+15)
        .replace("int[] r=", "const r=").replace(";int p=", ";const p=").replaceAll("word(g,","g.word("));
    const g={R:Array(16).fill(0),ret:new Map([28,92,144,188].map((a,i)=>[a,q.links[i]])),
        word(a,v){return this.ret.get(a)===v;},readProvedCartByte(p,v){assert.equal(p,x.version);return v;},rb(){return -1;}};
    Object.assign(g.R,{4:x.version,5:0x02000120,7:0x02000100,10:37,13:0x03007e00,14:q.lr});
    assert.equal(fn(g),x.value);
    for(const [r,v] of [[4,x.version+1],[5,0x02000122],[7,0x06001000],[10,38],[13,0x03007ff0],[14,q.lr+2]]){
        const a=g.R[r];g.R[r]=v;assert.equal(fn(g),-1);g.R[r]=a;
    }
    for(const [o,v] of [...g.ret]){g.ret.delete(o);assert.equal(fn(g),-1);g.ret.set(o,v);}
    assert.equal(get({...x.give,frontier:x.give.frontier+1}),null);
    assert.equal(get(x.give,a=>a===x.version),null);
    for(const [p,v] of [[x.from+4,0x2126],[x.from+10,0x2003],[x.leaf,0x7820],[x.leaf+6,0x0189],[x.leaf+16,0x8028],
        [x.endLeaf+12,0x83b9],[x.getter+12,0x2119]]){
        const o=x.rom.readUInt16LE(p-R);x.h(p,v);assert.equal(get(),null);x.h(p,o);
    }
    x.w(x.table+37*4,x.leaf+2);assert.equal(get(),null);x.w(x.table+37*4,x.leaf);
    x.b(x.version,16);assert.equal(get(),null);x.b(x.version,x.value);
    assert.deepEqual(get(),q);
}
console.log("starter origin version: 2 relocated cases, 42 denials");
