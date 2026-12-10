"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),crypto=require("node:crypto"),path=require("node:path");
const [input,generated]=process.argv.slice(2),rom=fs.readFileSync(input),base=0x08000000;
a.equal(crypto.createHash("sha256").update(rom).digest("hex"),
    "e18972a528ee210212a100a77bbd10b606487d67d2dcd4ccf0b6cee762c66dd7");
const crt0=0x08006630,crt1=crt0+0xd5c;
function guard(p,n){
    a.ok(p>=base&&p+n<=base+rom.length);
    a.ok(p+n<=crt0||p>=crt1,"do not inspect copied .data bytes");
}
const h=p=>{guard(p,2);return rom.readUInt16LE(p-base);};
const w=p=>{guard(p,4);return rom.readUInt32LE(p-base);};
const sx=(v,bits)=>v<<(32-bits)>>(32-bits);
const expect=(p,ops)=>a.deepEqual(ops.map((_,i)=>h(p+2*i)),ops,"at "+p.toString(16));
const bcond=p=>p+4+2*sx(h(p)&255,8);
const bl=p=>{
    const hi=h(p),lo=h(p+2);
    a.equal(hi&0xf800,0xf000);a.equal(lo&0xf800,0xf800);
    return p+4+(sx(hi&2047,11)<<12)+(lo&2047)*2;
};
function literal(p,r){
    const op=h(p);a.equal(op&0xff00,0x4800|r<<8);
    return w(((p+4)&~3)+4*(op&255));
}
const keys=new Map();
if(generated)for(const name of fs.readdirSync(generated))if(/^JavaBlock\d+\.java$/.test(name)){
    const text=fs.readFileSync(path.join(generated,name),"utf8");
    for(const m of text.matchAll(/^case 0x([\da-f]+): (f\d+)\(g\);/mg))keys.set(parseInt(m[1],16),[text,m[2]]);
}
function prior(k,patterns=[]){
    if(!generated)return;
    const v=keys.get(k);a.ok(v,"missing historical translated case "+k.toString(16));
    const [text,name]=v,begin=text.indexOf("static void "+name+"(Game g)");
    a.ok(begin>=0);
    const end=text.indexOf("\nstatic void f",begin+1),body=text.slice(begin,end<0?undefined:end);
    for(const part of patterns)a.ok(body.includes(part),part);
}
const pair=literal(0x080015e8,0),ctx=w(pair),pointer=w(pair+4);
a.equal(pair,0x08004c60);a.equal(ctx,0x030003e0);a.equal(ctx&7,0);
a.ok(pointer&1,"ARM7TDMI BX selects Thumb here");
const call=0x08001600,vene=bl(call),dest=pointer&~1;
a.ok(dest<crt0);
expect(0x080015ea,[0x6801,0x9101,0x6840,0x9002,0x2604]); // R0/R1 pointer words stored at separate SP slots, length count set separately
expect(0x080015f6,[0x9008,0xa908,0x9801,0x0032,0x9b02]); // R1 stack output, R0 from SP+4, R2 length, R3 from SP+8
a.equal(h(vene),0x4718); // BX R3; do not use nearby bytes to guess another instruction or target.
prior(0x080015e1,["g.ww((R[13] + 4), R[1]);","R[0] = g.rw(R[0] + 4);","g.ww((R[13] + 8), R[0]);"]);
prior(0x080015f5,["R[1] = R[13] + 32;","R[0] = g.rw((R[13] + 4));","R[3] = g.rw((R[13] + 8));","R[15] = 0x0800165c"]);
prior(vene|1,["R[15] = R[3] & ~0x1;"]);
prior(pointer);

// For the proved R2=4 call only: verify the alignment and short-count
// branch corridor. SP+12 retains the original R0; the temp push/pop
// cancels below that slot. The short branch bypasses the bulk loop.
expect(dest,[0xb5f0,0xaf03,0xb08b,0x9003,0x0740,0xd000,0xe0e4,0x2007,0x4010,0x2300,
    0x1a15,0xb408,0xbc10,0x415b,0x4282,0xd200,0xe0df,0x2d00,0x9204,0xd075]);
const short=bcond(dest+38);
expect(short,[0x42a2,0xd056,0x9b03]); // positive count versus zero cursor; restore R3 from SP+12.
a.equal(short,0x080030e8);
prior(short|1);
const from=short+6,stop=0x0800315e;
function measureWindow(halfword){
    const fields=new Map();
    for(let p=from;p<stop;p+=2){
        const op=halfword(p);
        if((op&0xf000)===0x6000){
            a.equal(op>>>3&7,3,"word access through attested context");
            a.notEqual(op&7,3,"never overwrite/escape context register");
            const offset=(op>>>6&31)*4, f=fields.get(offset)??{offset,width:4,reads:0,writes:0};
            if(op&0x0800)f.reads++;else f.writes++;
            fields.set(offset,f);
        }else if((op&0xf000)===0x9000){
            a.notEqual(op>>>8&7,3,"context register cannot escape or reload");
            if((op&0x0800)===0)a.notEqual((op&255)*4,12,"original stack spill cannot be clobbered");
        }else if((op&0xfc00)===0x4000){
            a.notEqual(op&7,3);a.notEqual(op>>>3&7,3);
        }else if((op&0xe000)===0){
            a.notEqual(op&7,3);a.notEqual(op>>>3&7,3);
            if((op&0xf800)===0x1800&&!(op&0x0400))a.notEqual(op>>>6&7,3);
        }else if((op&0xe000)===0x2000){
            a.notEqual(op>>>8&7,3);
        }else throw Error("unknown effects before narrowed footprint at "+p.toString(16));
    }
    const observed=[...fields.values()].sort((x,y)=>x.offset-y.offset);
    return observed;

}

const observed=measureWindow(h);
a.deepEqual(observed,Array.from({length:8},(_,i)=>({offset:4*i,width:4,reads:1,writes:1})));
function examineTail(halfword){
    const at=0x0800315e,last=0x080031a0,stores=[];
    // Branch either returns or passes through an output loop.
    a.deepEqual([halfword(at),halfword(at+2)],[0x42ac,0xd91b]);
    a.deepEqual([halfword(at+4),halfword(at+6),halfword(at+8)],[0x9800,0x990a,0x1843]);
    // The two loads are not from the context spill and ADD replaces R3
    // before any memory write. No claimed relation to the output argument.
    for(let pc=at+4;pc<=last;pc+=2){
        const op=halfword(pc);
        if((op&0xf000)===0x9000){
            a.notEqual((op&255)*4,12,"tail must not load or modify the context spill");
            if(!(op&0x0800))stores.push({kind:"stack-relative",site:pc,width:4});
        }else if((op&0xf800)===0x7000){
            a.equal(op,0x7011,"exact static tail byte-write site");
            stores.push({kind:"computed-register-base",site:pc,width:1});
        }else if((op&0xf000)===0xd000){
            a.equal(pc,0x08003198);a.equal(op,0xd1f6);
        }else if(pc>=0x0800319a){
            a.equal(op,[0xb00b,0xbcf0,0xbc01,0x4700][(pc-0x0800319a)/2]);
        }else a.ok((op&0xe000)===0||(op&0xe000)===0x2000||(op&0xfc00)===0x4000,
            "unaccounted tail effect at "+pc.toString(16));
    }
    return stores;
}
const outsideWindowStores=examineTail(h);
a.deepEqual(outsideWindowStores,[{kind:"stack-relative",site:0x08003168,width:4},
    {kind:"computed-register-base",site:0x08003188,width:1}]);
// This scoped certificate is symbolic in the caller SP at BL. Exact opcodes
// exclude hidden writes to saved indices/pointers and unknown control edges.
function outputBound(halfword){
    const same=(p,ops)=>a.deepEqual(ops.map((_,i)=>halfword(p+2*i)),ops,
        "output-address corridor changed at "+p.toString(16));
    same(0x080015f6,[0x9008,0xa908,0x9801,0x0032,0x9b02,0xf000,0xf82c]);
    same(0x080015f2,[0x2604,0x4818]);
    same(vene,[0x4718]);
    same(dest,[0xb5f0,0xaf03,0xb08b,0x9003,0x0740,0xd000,0xe0e4,0x2007,0x4010,0x2300,
        0x1a15,0xb408,0xbc10,0x415b,0x4282,0xd200,0xe0df,0x2d00,0x9204,0xd075]);
    same(short,[0x42a2,0xd056,0x9b03]);
    same(from,[0x6818,0x900a,0x691e,0x4046,0x689a,0x9207,0x0030,0x4050,
        0x6098,0x685d,0x9408,0x695a,0x406a,0x9206,0x68d8,0x9009,0x4042,
        0x60da,0x9c07,0x0462,0x4072,0x611a,0x699a,0x9200,0x4054,0x0022,
        0x980a,0x4042,0x601a,0x69da,0x9809,0x9201,0x4050,0x0006,0x9505,
        0x406e,0x605e,0x0ce6,0x0342,0x1992,0x000e,0x619a,0x0cc0,0x0361,
        0x1808,0x61d8,0x9807,0x0bc0,0x9c04,0x9909,0x0449,0x1808,0x9906,
        0x4048,0x9d08,0x6158]);
    same(stop,[0x42ac,0xd91b,0x9800,0x990a,0x1843,0x9602,0x9e05,0x9901,
        0x4171,0x0a58,0x05ca,0x1810,0x05db,0x0a4a,0x1899,0x9a0a,0x1889,
        0x4170,0x9a02,0x1952,0x1b63,0x7011,0x0a09,0x0604,0x1909,0x1c52,
        0x1e5b,0x0a00,0x2b00,0xd1f6]);
    // R4 is initially zero (PUSH zero R3; POP R4), saved at callee
    // SP+32. Original count R2 is saved at callee SP+16. R1 remains
    // caller SP+32 until the MOV to R6, which is saved at callee SP+8.
    // Tail reloads length=4 (R4), index=0 (R5), and the buffer (R2).
    // The loop only increments that byte address and decrements count.
    return {site:0x08003188,base:"caller SP at BL",offsets:[32,33,34,35],
        conditionalOn:"callee stack and writable context do not physically alias; no external mutation"};
}
const symbolicOutput=outputBound(h);
// Code-reader overlays test refusal independently of release SHA.
const override=(site,op)=>p=>p===site?op:h(p);
a.throws(()=>measureWindow(override(from,0x7818))); // replace word read with byte read
a.throws(()=>examineTail(override(0x08003166,0x46c0))); // omit context-register overwrite
a.throws(()=>examineTail(override(0x08003182,0x9a03))); // reload original context spill
a.throws(()=>outputBound(override(0x0800313e,0x0006))); // R6 derives from data, not caller buffer
a.throws(()=>outputBound(override(0x08003190,0x1c92))); // address advances by two bytes
a.throws(()=>outputBound(override(0x0800315a,0x9d04))); // index no longer from zero spill
console.log(JSON.stringify({scope:"linked fixture path; static footprint only, no data bytes or algorithm",
    pair,contextAddress:ctx,callbackKey:pointer,veneer:vene,knownLengthBytes:4,priorJavaCrossChecked:!!generated,
    provenance:"same ROM pair, distinct stack slots, BL and register BX",
    footprint:observed,endsBefore:stop,outsideWindowStores,symbolicOutput,tailPhysicalAliasUnproved:true,provesObjectExtent:false,provesInitializer:false,
    provesUnseenCallersOrOtherLengths:false}));
