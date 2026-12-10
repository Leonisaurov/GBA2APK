"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    api=require("../palette-buffer-copy"),ROM=0x08000000;
const b=Buffer.alloc(0x2800),helper=0x340,wrapper=0x480,caller=0x240,palette=0x600,init=0xb40,
    a=0x02008400,backup=a+1024,
    h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
    seq=(p,ops)=>ops.forEach((x,i)=>h(p+2*i,x)),
    bl=(p,to)=>{const d=to-p-4;seq(p,[0xf000|((d>>12)&2047),0xf800|((d>>1)&2047)]);},
    lit=(p,r,pool,value)=>{h(p,0x4800|(r<<8)|((pool-((p+4)&~3))/4));w(pool,value);},
    expand=v=>((v&31)<<3)|((v&31)>>>2),
    rgb=v=>(((v&0x8000)<<16)|(expand(v)<<16)|(expand(v>>>5)<<8)|expand(v>>>10));
lit(caller,0,caller+0x20,ROM+palette);
seq(caller+2,[0x1c19,0x2220]);bl(caller+6,helper);
seq(helper,[0xb570,0x1c06,0x1c0c,0x1c15,0x0424,0x042d,0x0be4,0,0x1861,0x0c6d,0x1c2a,
    0,0,0,0x1824,0x1c30,0x1c21,0x1c2a,0,0,0xbc70,0xbc01,0x4700]);
lit(helper+14,1,helper+0x40,a);lit(helper+26,0,helper+0x44,backup);
bl(helper+22,wrapper);bl(helper+36,wrapper);seq(wrapper,[0xdf0b,0x4770]);
seq(init,[0,0,0,0x20f1,0x0040,0x1809,0x1812,0x2304,0x89a0,0x8010,0x89a0,0x8008,
    0x3102,0x3202,0x3b01,0x2b00,0xdaf6]);
lit(init,2,init+0x2c,a);lit(init+2,4,init+0x30,ROM+palette);lit(init+4,1,init+0x34,backup);
const expected=Array.from({length:16},(_,i)=>(0x1234+i*83)&32767);
expected.forEach((v,i)=>h(palette+2*i,v));
const row=(source,bytes)=>({source:ROM+source,bytes,helper:ROM+helper});
const regular=Array.from({length:255},(_,i)=>{const p=0x1000+2*i;h(p,(i*211)&32767);return row(p,2);});
const dual=Array.from({length:17},(_,i)=>{
    const p=0x1800+32*i,data=Array.from({length:16},(_,j)=>((i+1)*103+j*521)&65535);
    data.forEach((v,j)=>h(p+2*j,v));
    return {...row(p|1,32),verifiedColors:data.map(rgb)};
});
const baseline=api.prepare(b,regular),normalKey=(ROM+palette)+":32",
    rows=plan=>plan.plans[0]?.[0]?.rows,
    keys=xs=>xs.map(r=>r.source+":"+r.bytes);
assert.equal(rows(baseline).size,256,"256 exactly, including the real caller");
assert.deepEqual(rows(baseline).get(normalKey)?.colors,expected.map(rgb));
assert.equal(baseline.peekSites.size,2);
assert.equal(baseline.sites.get(ROM+wrapper),"NativePaletteBufferCopy.transfer0(g)");
const added=api.prepare(b,[...regular,...dual.slice(0,2)]);
assert.equal(rows(added)?.size,258,"two valid views should not exhaust a full regular budget");
for(const [i,key] of keys(dual.slice(0,2)).entries())assert.deepEqual(rows(added).get(key)?.colors,dual[i].verifiedColors);
for(const [key,p] of rows(baseline))assert.deepEqual(rows(added).get(key),p);
assert.deepEqual(added.sites,baseline.sites);
assert.deepEqual(added.peekSites,baseline.peekSites);
const exact16=api.prepare(b,[...dual.slice(0,16),...regular]);
assert.equal(rows(exact16)?.size,272,"the separate view budget includes 16");
const over=api.prepare(b,[...dual,...regular]);
assert.deepEqual(over,baseline,"too many views disable only views, not proved normal plans");
const temp=fs.mkdtempSync(path.join(os.tmpdir(),"gba2apk-dual-cap-"));
try{
    for(const [name,plan] of [["before",baseline],["over",over]]){
        const dest=path.join(temp,name);fs.mkdirSync(dest);api.emit(dest,plan.plans);
    }
    const emit=p=>fs.readFileSync(path.join(temp,p,"NativePaletteBufferCopy.java"));
    assert.deepEqual(emit("before"),emit("over"),"overflow cannot change emitted standalone helper");
}finally{fs.rmSync(temp,{recursive:true,force:true});}
console.log("PASS two RGB views coexist with 256 existing rows; view 17 preserves byte-identical ordinary output");
