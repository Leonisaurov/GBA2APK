"use strict";
const a=require("node:assert/strict"),verify=require("./verify"),path=require("node:path");
const checkout=process.argv[2]??path.resolve(__dirname,"../..");
const {crtRegions}=require(path.resolve(checkout,"tools/crt-resource-audit.js"));
const ROM=0x08000000,E=0x02000000,I=0x03000000,source=ROM+0x400;
const objs=new Map([["immutable-object",{at:source,bytes:16}]]);
const certify=(r,offset,bytes)=>({descriptor:r.id,sourceOwner:r.sourceOwner,mode:r.mode,offset,bytes,address:r.source+offset});
function copy(id,destination){
    const r={id,mode:"copy",destination,source,control:0x84000004,sourceOwner:"immutable-object"};
    return {...r,owners:[certify(r,0,8),certify(r,8,8)]};
}
function fill(id,destination){
    const r={id,mode:"fill",destination,source,control:0x85000004,sourceOwner:"immutable-object"};
    return {...r,owners:[certify(r,0,4)]};
}
// Independent real CRT geometry test. The checker does not consume
// any initializer bits, and no game/compiler is invoked.
function originalCrt(rows){
    const rom=Buffer.alloc(0x500),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    [0xe28f40b8,0xe8b40007,0xe3500000,0x1f0b0000,0x1afffffb].forEach((op,i)=>w(0xc0+i*4,op));
    rows.forEach((r,i)=>{const p=0x180+12*i;w(p,r.source);w(p+4,r.destination);w(p+8,r.control);});
    return crtRegions(rom);
}
const c=copy("copy-A",E+0x100),f=fill("fill-B",E+0x110);
let out=verify([c,f],objs);
a.equal(out.closed,true);a.equal(originalCrt([c,f]).length,2);
a.deepEqual(out.rows.map(r=>[r.distinctSourceWords,r.writeWords]),[[4,4],[1,4]]);
// Shared immutable source and adjacent (not overlapping) destinations are safe.
a.deepEqual(out.overwrites,[]);
a.equal(verify([c,fill("different-bank",I+0x100)],objs).closed,true);
const overlapping=fill("active-fill",E+0x10c);
a.equal(verify([overlapping],objs).closed,true);a.equal(originalCrt([overlapping]).length,1);
out=verify([c,overlapping],objs);
a.equal(out.closed,false);a.ok(out.rows.every(r=>r.localEffectValid));
a.deepEqual(out.overwrites,[{first:"copy-A",later:"active-fill",area:2,offset:0x10c,bytes:4,mirror:false}]);
a.equal(originalCrt([c,overlapping]).length,0);
const reverse=verify([overlapping,c],objs);
a.equal(reverse.closed,false);
a.equal(reverse.overwrites[0].first,"active-fill");
a.equal(reverse.overwrites[0].later,"copy-A");
console.log("PASS active copy and fill each valid alone, but table destination overwrite rejects; exact adjacency and independent bank pass");

const mirror=fill("aligned-mirror",E+0x40000+0x10c);
out=verify([c,mirror],objs);
a.equal(out.closed,false);a.equal(out.rows[1].localEffectValid,true);
a.equal(out.rows[1].canonical,false);
a.equal(out.overwrites[0]?.mirror,true);a.equal(out.overwrites[0]?.bytes,4);
a.equal(originalCrt([mirror]).length,0); // Production shape does not authorize mirrors.
a.equal(verify([fill("boundary",I+0x7ffc)],objs).rows[0].reason,"destination-wraps-physical-bank");
a.equal(verify([fill("misaligned",E+0x10f)],objs).rows[0].reason,"unaligned-word-transfer");
console.log("PASS aligned EWRAM mirror still aliases; reject mirror, wrap and unaligned destination rather than infer layout");

function why(row,owners){return verify([{...row,owners}],objs).rows[0].reason;}
a.equal(why(f,[certify(f,0,4),certify(f,0,4)]),"fill-needs-one-source-word-owner");
a.equal(why(f,[certify(f,0,16)]),"fill-needs-one-source-word-owner");
a.equal(why(f,[certify(f,0,2),certify(f,2,2)]),"fill-needs-one-source-word-owner");
a.equal(why(c,[certify(c,0,8),certify(c,4,12)]),"overlapping-source-offset");
a.equal(why(c,[certify(c,0,8),certify(c,12,4)]),"missing-source-offset");
a.equal(why(c,[certify(c,0,4)]),"missing-source-offset");
a.equal(why(c,[certify(c,0,16),{...certify(c,0,4),descriptor:f.id}]),"foreign-owner");
a.equal(verify([c,{...f,id:"no-op",control:0x85000000,owners:[]}],objs).closed,true);
a.equal(verify([],objs).closed,false);
a.equal(verify([{...f,id:"only-no-op",control:0x85000000,owners:[]}],objs).closed,false);
console.log("PASS fill's source witness must be one word; copy requires a complete nonoverlapping source partition; count zero writes nothing");
