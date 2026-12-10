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

function wrapper(half) {
    const exact=(p,ops)=>a.deepEqual(ops.map((_,i)=>half(p+i*2)),ops,"wrapper receipt drift at "+p.toString(16));
    // Initial stores: R1 length -> frame+28, R0 base -> frame+24.
    exact(0x08000e08,[0xb5f0,0xaf03,0x4eb6,0x44b5,0x4cb6,0x446c,0x4672,0x9205,0x9107,0x9006]);
    // In this chosen corridor R6 is zero before the frame's initial
    // length reload and the cursor initializes from R6. Returning
    // calls are not presumed to certify arbitrary spill preservation.
    exact(0x08000e84,[0x6b50,0x2600,0x1828,0xb440,0xbc02,0x4171,0x42a8,0xd200,0xe1d0,
        0x2807,0xb401,0xbc20,0xd1e0,0x9907,0x2900,0xd01e,0x0034]);
    // Unsigned L >= k required. Only then form base+k and L-k.
    // Preparing R0/R1 after that cannot change R2/R3 before BL.
    exact(0x08000ea6,[0x42a1,0xd200,0xe1c0,0x9806,0x1902,0x1b0b,
        0x48e6,0x4468,0x49e6,0x4469,0xf000,0xfa6b]);
    // Rejoin checks wrap, reloads length and exits at equality. Any
    // cursor past length must go through the unsigned guard next time.
    exact(0x08000ebe,[0x9908,0x6b88,0x4aeb,0x4010,0xd120,0x6b48,0x1820,0xb440,
        0xbc02,0x4171,0x42a0,0xd200,0xe1af,0x9907,0x4288,0xb401,0xbc10,0xd1e1]);
    // BL target first excludes length zero before starting indexed reads.
    exact(0x080013a2,[0x2b00,0xd100,0xe0f5,0x6809,0x2000]);
    // Relevant sink snippets only: compare incremented index with bound,
    // byte read, and LF branch. Not a proof of all sink writes/callees.
    exact(0x080013be,[0x9806,0x1c40,0x4298,0xd100,0xe0e3,0x9006,0x5c10,0x280a,0xd10c]);
    for(let k=0;k<=observed.length;k++) {
        const child=observed.address+k, remaining=observed.length-k;
        a.equal(child+remaining,observed.address+observed.length);
        for(let i=0;i<remaining;i++)a.ok(child+i<observed.address+observed.length);
    }
    return {scope:"body forwarding edge and re-entry guard only", sink:0x08001395,
        condition:"original argument spills preserved, no uncontrolled side entry or memory alias",
        codec:"unproved",provesAllSinkEffects:false,authorizesBacking:false};
}
a.throws(()=>wrapper(override(0x08000e18,0x9106)),/receipt drift/);
a.throws(()=>wrapper(override(0x08000ea8,0xd900)),/receipt drift/);
a.throws(()=>wrapper(override(0x08000eb0,0x1acb)),/receipt drift/);
a.throws(()=>wrapper(override(0x08000ee0,0xd1e2)),/receipt drift/);
console.log(JSON.stringify({...observed,entryScope:"one linked Thumb literal and BL; not rootedness",
    wrapper:wrapper(h),authorizesBacking:false}));
