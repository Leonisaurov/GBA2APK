"use strict";
const t=require("node:assert/strict"),model=require("../bounded-scalar-fields");
const R=0x08000000;
function fixture(z){
    const rom=Buffer.alloc(0x2400),p=0x500+z,bytes=0x1200+z,table=0x1500+z,c=0x700+z,
        h=(a,v)=>rom.writeUInt16LE(v,a),w=(a,v)=>rom.writeUInt32LE(v>>>0,a),s=(a,l)=>l.forEach((x,i)=>{if(x!==null)h(a+2*i,x);}),
        lit=(a,reg,p,v)=>{const delta=(p-((a+4)&~3))/4;t.ok(Number.isInteger(delta)&&delta>=0&&delta<=255);
            h(a,0x4800|reg<<8|delta);w(p,v);};
    s(p-0x5a,[0xb5f8,0x23a6,0x011b,0x58c3,0x0004,0x2b01,0xd017]);
    s(p-28,[null,0x58e3,0x2b01,0xd013,null,0x58e3,0x2b00,0xd00b]);
    s(p-10,[0x2b13,0xdc24,0x3b01,0x009b,0x18d3,0x6dda,null,0x50e2,0xbcf8,0xbc01,0x4700]);
    lit(p-20,3,p+32,0x30);lit(p+2,3,p+36,0x34);lit(p-12,2,p+40,R+bytes-92);
    // Use non-integer floats to check exact binary32 decimal/Java text parity.
    for(let i=0;i<19;i++)rom.writeFloatLE(0.0011+i*0.401,bytes+i*4);
    s(c,[0x2203,0x4b03,0x5c1b,0x4013,0x2b02,0xd100,0x3820,0x4770]);w(c+16,R+table);
    for(let i=0;i<=127;i++)rom[table+i]=i<32||i===127?i>=9&&i<=13?40:32:
        i===32?136:i>=48&&i<=57?4:i>=65&&i<=90?i<=70?65:1:i>=97&&i<=122?i<=102?66:2:16;
    return {rom,bytes,table,c,p};
}
function bridge(r){return {length:r.length,readUInt8:r.readUInt8.bind(r),
    readUInt16LE:r.readUInt16LE.bind(r),readUInt32LE:r.readUInt32LE.bind(r)};}
for(const z of [0,0x204]){
    const f=fixture(z),a=model.levelCurves(f.rom),b=model.cLocaleCaseConversion(f.rom),
        portable=bridge(f.rom);
    t.deepEqual([...a.keys()],[R+f.p]);
    t.deepEqual([...b.keys()],[R+f.c+4]);
    t.deepEqual(model.levelCurves(portable),a);
    t.deepEqual(model.cLocaleCaseConversion(portable),b);
    const values=Array.from({length:19},(_,i)=>f.rom.readFloatLE(f.bytes+4*i));
    t.deepEqual([...a.values()][0].assignment.match(/Float\.floatToRawIntBits\([^)]+\)/g),
         values.map(v=>"Float.floatToRawIntBits("+v+"f)"));
    for(const invalid of [0x7f800000,0xff00ab12,0x7fa00001,1,0x80000000,0x42800001]){
        const r=Buffer.from(f.rom);r.writeUInt32LE(invalid,f.bytes);
        t.equal(model.levelCurves(bridge(r)).size,0);
    }
    const wrong=Buffer.from(f.rom);wrong[f.table+0x41]=2;
    t.equal(model.cLocaleCaseConversion(bridge(wrong)).size,0);
}
console.log("Factory integer-only ROM bridge: 2 relocated float and C-locale positives, 14 denials");
