"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),ROM=0x08000000,out=process.argv[2],crt=require("../crt-resource-audit"),
    prep=require("../vram-tile-uploads").vramTileUploads;
for(const [id,p,boot,armSrc,armDest,v] of [[0,0x4a6,0x260,0xa00,0x03002800,0x750],[1,0x568,0x2d0,0xbf0,0x02001100,0x820]]){
    const b=fs.readFileSync(`${out}/decimal-${id}.gba`),base=0x1400+id*0x200,vr=0x06000200+id*0x200,refs=p+0x1a0&~3;
    const h=(q,v)=>b.writeUInt16LE(v,q),w=(q,v)=>b.writeUInt32LE(v>>>0,q),seq=(q,...v)=>v.forEach((n,i)=>h(q+2*i,n));
    const lit=(q,r,k,v)=>{h(q,0x4800|r<<8|((k-((q+4)&~3))>>>2));w(k,v);};
    const bl=(q,t)=>{const d=(t-q-4)>>1;seq(q,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    // Original CRT fixture has a distinct probe entry per geometry.
    w(v+8,armDest+56);
    seq(p-2,0x2200,0,0x801a,0,0,0x801a,0,0x3220,0,0);
    lit(p,3,refs,0x0400001c);lit(p+4,3,refs+4,0x0400001e);
    lit(p+6,1,refs+8,ROM+base);lit(p+10,0,refs+12,vr);bl(p+14,v);
    const ranges=[[base,vr,32],[base+32,vr+32,96],[base+128,vr+64,64]];
    let q=p+18;
    for(let i=1;i<3;i++){
        const n=ranges[i][2],shift=i===1,call=q+(shift?8:6);
        h(q,0x2200|(shift?n/2:n));lit(q+2,1,refs+8+i*8,ROM+ranges[i][0]);lit(q+4,0,refs+12+i*8,ranges[i][1]);
        if(shift)h(q+6,0x0052);bl(call,v);q=call+4;
    }
    h(q,0xe7fe);
    for(const [i,[s,,n]] of ranges.entries())for(let k=0;k<n;k++)b[s+k]=(17*i+k*7+id)&255;
    const banks=x=>crt.closedPlans(x,true).flatMap(g=>g.rows.flatMap(r=>r.bank?[r.bank]:[])),model=x=>prep(x,banks(x));
    assert.equal(model(b).plans[0]?.copies.length,3);
    for(const [source,expected] of [[refs+32,1],[refs+8,0],[refs+20,0],[v,0]]){
        const x=Buffer.from(b);
        if(expected)for(let i=0;i<32;i++)x[source+i]=(i*7+31)&255;
        x.writeUInt32LE(ROM+source,refs+8);
        assert.equal(model(x).plans.length,expected,"VRAM tile versus live code/literal");
    }
    for(const edit of [x=>x.writeUInt16LE(0x800a,p+2),x=>x.writeUInt32LE(vr+1,refs+12),x=>x.writeUInt32LE(armDest,v+8),
        x=>x.writeUInt16LE(0x2201,p+18),x=>x.writeUInt32LE(ROM+p,refs+8)]){
        const x=Buffer.from(b);edit(x);assert.equal(model(x).plans.length,0);
    }
    fs.writeFileSync(`${out}/vram-upload-${id}.gba`,b);
    fs.writeFileSync(`${out}/vram-upload-${id}.expect`,[ROM+q,vr,ROM+base,id].join(" ")+"\n");
    const orig=Buffer.from(b);orig.writeUInt32LE(ROM+armSrc+56,v+8);
    fs.writeFileSync(`${out}/vram-upload-${id}.ref`,orig);
}
console.log("PASS two independent exact tile lanes, shifted sizes, overlap, and ten negative witnesses");
