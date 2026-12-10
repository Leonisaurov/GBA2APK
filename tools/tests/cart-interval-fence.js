"use strict";
const assert=require("node:assert/strict"),{cartridgeFence,installFastSetGuards,replaceOriginalThumbSites}=require("../cart-interval-fence");
const base=0x08000000;

// Check physical edges, including byte lanes sharing one halfword and
// intervals spanning more than one packed bitset byte.
for(const size of [1,15,16,17,129,513]){
    const fence=cartridgeFence(size),reference=new Set();
    for(let i=0;i<80;i++){
        const p=(i*7)%size,n=Math.min(size-p,1+(i*3)%41);
        const marked=fence.protect(base+p,n);
        assert(marked);
        for(let j=p>>>1;j<=(p+n-1)>>>1;j++)reference.add(j);
        for(let start=0;start<size;start++)for(const len of [1,2,16]){
            const conflict=start+len>size||Array.from({length:len},(_,j)=>j+start).some(j=>reference.has(j>>>1));
            assert.equal(fence.intersects(base+start,len),conflict);
        }
    }
    assert(fence.intersects(base-1,1)&&fence.intersects(base+size,1)&&fence.intersects(base,0));
    assert(!fence.protect(base+size,1)&&!fence.protect(base,1.5));
}
const f=cartridgeFence(256),p=off=>base+off;
f.thumbLiteral(p(0x12),0x4805); // aligned PC+4, five words
f.thumbLiteral(p(0x4),0x2000); // not a literal
f.armLiteral(p(0x40),0xe59f0003); // misaligned word, physically aligned
f.armLiteral(p(0x60),0xe5df1001); // byte lane
f.armLiteral(p(0x80),0xe15f20b2); // negative-offset halfword
f.armLiteral(p(0xa0),0xe1df30d3); // signed byte
f.armLiteral(p(0xc0),0xe1df30f2); // signed halfword
f.armLiteral(p(0xe0),0xf59f0000); // NV does not read
for(const i of [0x28,0x2b,0x48,0x4b,0x68,0x69,0x86,0x87,0xaa,0xab,0xca,0xcb])assert(f.intersects(p(i),1));
for(const i of [0x4,0x26,0x2c,0x46,0x4c,0x6a,0x90,0xac,0xcc,0xe8])assert(!f.intersects(p(i),1));

const text="gba_swi(12, 134217760);",good={key:p(0x21),lines:["  /* 0x8000020: SWI #12 */",`  ${text}`,"  R[15] = 0x8000022u;"]};
const other={...good,lines:[good.lines[0],`  if(!previous(g)){ ${text} }`,good.lines[2]]};
const alias={...good,aliasOf:p(0x21),lines:good.lines.slice()},arm={...good,key:p(0x20),lines:good.lines.slice()};
const wrong={...good,lines:["  /* 0x8000022: SWI #11 */",`  ${text}`]};
const guards=new Map([[p(0x20),"guard(g)"],[p(0x22),"guard(g)"]]);
assert.equal(installFastSetGuards([good,other,alias,arm,wrong],guards,a=>a===p(0x20),()=>text),1);
assert.equal(good.lines[1],`  if(!(guard(g))){ ${text} }`);assert.equal(good.lines[2],"  R[15] = 0x8000022u;");
assert(other.lines[1].includes("previous(g)"));
for(const b of [alias,arm,wrong])assert.equal(b.lines[1],`  ${text}`);
const source="R[1] = gba_ldrsh(R[1] + R[0]);",scoped="R[1]=scopedWaitOrSignedRead(g);";
const countdown={key:p(0x41),lines:["  /* 0x8000040: LDRSH R1, [R1, R0] */",`  ${source}`,"  next();"]};
const otherWait={...countdown,lines:[countdown.lines[0],"  existing();",countdown.lines[2]]};
assert.equal(replaceOriginalThumbSites([countdown,otherWait],new Map([[p(0x40),scoped]]),()=>source,c=>c),1);
assert.deepEqual(countdown.lines.slice(1),[`  ${scoped}`,"  next();"]);
assert.equal(otherWait.lines[1],"  existing();");
console.log("PASS physical cartridge ownership, static PC literals and exact late SWI fallback");

// A consumer of the identical full word can share scalar ownership,
// but no other fence query loses the original lanes.
{
    const f=cartridgeFence(128),base=0x08000000;
    assert(f.shareScalar(base+8,4));
    assert(f.intersects(base+8,4));
    assert(!f.intersectsExclusive(base+8,4));
    assert(!f.shareScalar(base+9,4));
    assert(!f.shareScalar(base+8,2));
    f.protect(base+9,1);
    assert(f.intersectsExclusive(base+8,4));
}

{
    const {cartridgeFence}=require("../cart-interval-fence"),a=require("node:assert/strict"),base=0x08000000;
    const held=cartridgeFence(256,{trackByteLanes:true});
    a.equal(held.protect(base+101,2),true);
    a.equal(held.intersects(base+103,2),true); // Coarse physical halfword.
    a.equal(held.intersectsBytes(base+103,2),false);
    a.equal(held.intersectsBytes(base+102,2),true);
    a.equal(held.shareScalar(base+104,4),true);
    a.equal(held.intersectsBytes(base+103,2),true);
    a.equal(held.intersectsBytes(base+103,2,false),false);
    a.equal(held.intersectsBytes(base+255,2),true);
    const coarse=cartridgeFence(256);
    coarse.protect(base+101,2);
    a.equal(coarse.intersectsBytes(base+103,2),true);
}

// A native scalar companion is visible to ordinary/exclusive consumers.
// An exact scope may admit it, but a foreign reader or byte owner still wins.
{
    const at=base+3,w={site:base+128},h={site:base+160};
    const f=cartridgeFence(256,{trackByteLanes:true});
    const allow=(a,o)=>a===at&&o===w||a===at+1&&o===h;
    assert(f.protectOwnedByte(at,w));
    assert(f.protectOwnedByte(at,w));
    assert(f.protectOwnedByte(at+1,h));
    assert(f.intersectsExclusive(at,1));
    assert(f.intersects(at-1,1)); // halfword ownership unchanged
    assert(!f.intersectsBytes(at-1,1)); // exact lane isolation unchanged
    assert(f.intersectsBytes(at,2,false));
    assert(!f.intersectsBytes(at,2,true,allow));
    assert(f.intersectsBytes(at,2,true,(_,o)=>o===w));
    assert(f.protectOwnedByte(at,{site:base+190}));
    assert(f.intersectsBytes(at,2,true,allow));
    assert(!f.intersectsBytes(at+1,1,true,allow));
    assert(f.protect(at+1,1));
    assert(f.intersectsBytes(at+1,1,true,allow));
    const coarse=cartridgeFence(256);
    assert(coarse.protectOwnedByte(at,w));
    assert(coarse.intersectsBytes(at,1,true,allow));
}
