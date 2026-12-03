"use strict";
const a=require("node:assert/strict"), fs=require("node:fs"), crypto=require("node:crypto");
const rom=fs.readFileSync(process.argv[2]), base=0x08000000;
a.equal(crypto.createHash("sha256").update(rom).digest("hex"),
    "e18972a528ee210212a100a77bbd10b606487d67d2dcd4ccf0b6cee762c66dd7");
const c0=0x08006630,c1=0x0800738c;
function guard(p,n){
    a.ok(p>=base&&p+n<=base+rom.length);
    a.ok(p+n<=c0||p>=c1,"no copied .data may be decoded");
}
const h=p=>{guard(p,2);return rom.readUInt16LE(p-base);};
const w=p=>{guard(p,4);return rom.readUInt32LE(p-base);};
function decode(key,half,word){
    a.equal(key&1,1,"Thumb edge required");
    const pc=key&~1;
    const ldr=half(pc),add=half(pc+2),len=half(pc+4),hi=half(pc+6),lo=half(pc+8);
    a.equal(ldr&0xff00,0x4800,"LDR literal to R0");
    a.equal(add&0xff00,0x3000,"ADD immediate to R0");
    a.equal(len&0xff00,0x2100,"MOV immediate to R1");
    a.equal(hi&0xf800,0xf000,"BL prefix");
    a.equal(lo&0xf800,0xf800,"BL suffix");
    const literalAt=((pc+4)&~3)+4*(ldr&255), origin=word(literalAt);
    const target=pc+10+((hi<<21)>>9)+2*(lo&2047);
    const address=origin+(add&255),length=len&255;
    a.ok(address<=0xffffffff&&length>0&&address+length<=2**32);
    return {literalAt,origin,offset:add&255,callSite:pc+6,target:target|1,address,length};
}
function sameCall(key,half){
    const result=decode(key,half,w);
    a.deepEqual(result,{literalAt:0x08000a5c,origin:0x03001048,offset:68,
        callSite:0x08000a1a,target:0x08000e09,address:0x0300108c,length:23});
    // Corroborate mode at target by validating the first linked halfwords.
    a.deepEqual([half(0x08000e08),half(0x08000e0a)],[0xb5f0,0xaf03]);
    return result;
}
const key=0x08000a15, observed=sameCall(key,h);
const override=(site,op)=>p=>p===site?op:h(p);
a.throws(()=>sameCall(key,override(0x08000a16,0x3045))); // provenance preserves same register but shifts range
a.throws(()=>sameCall(key,override(0x08000a18,0x2118))); // would claim neighbor byte
a.throws(()=>sameCall(key&~1,h),/Thumb edge/);
a.throws(()=>sameCall(key,override(0x08000a1c,0xe9f5)),/BL suffix/);
console.log(JSON.stringify({...observed,scope:"one linked Thumb literal and BL; not rootedness",authorizesBacking:false}));
