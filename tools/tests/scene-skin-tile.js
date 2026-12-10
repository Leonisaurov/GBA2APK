"use strict";
const assert=require("node:assert/strict");
const {vramTileUploads}=require("../vram-tile-uploads"),COPY=require("../bounded-scalar-fields").armReferenceCopyBody();
const ROM=0x08000000;
for(let n=0;n<2;n++){
    const b=Buffer.alloc(0x2400),p=0x400+0x40*n,d=0x800+0x180*n,q=0x700,
        table=0x1200+0x80*n,bankDest=0x03000600+n*0x300,bankSource=0x1400+0x100*n,
        slot=0x03003100+n*0x80,dst=0x06010e00+n*0x80;
    const h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        seq=(p,...ops)=>ops.forEach((op,i)=>h(p+2*i,op));
    const lit=(p,r,pool,v)=>{h(p,0x4800|(r<<8)|((pool-((p+4)&~3))/4));w(pool,v);};
    const bl=(p,t)=>{const delta=(t-p-4)>>1;seq(p,0xf000|((delta>>11)&2047),0xf800|(delta&2047));};
    const br=(p,t)=>h(p,0xe000|(((t-p-4)>>1)&2047));
    COPY.forEach((op,i)=>w(bankSource+4*i,op));
    const banks=[{source:ROM+bankSource,dest:bankDest,bytes:COPY.length*4,
        instructions:COPY.map((x,i)=>({offset:i*4,width:4,thumb:false}))}];
    seq(p-24,0x22d0,0x4699,0x50e7);
    lit(p-18,3,p+0x80,0xffffe001);seq(p-16,0x83b3,0x84b3);
    lit(p-12,3,p+0x84,0x20004200);h(p-10,0x6233);
    lit(p-8,3,p+0x88,slot);seq(p-6,0x3108,0x50a1);lit(p-2,0,p+0x8c,dst);
    seq(p,0x6819,0x3ab0);bl(p+4,q);
    w(q,0xe7fd4778);w(q+4,0xe51ff004);w(q+8,bankDest+56);
    const arms=[d+0x10,d+0x28,d+0x3a,d+0x50],last=arms[3];
    seq(d-8,0x2b03,0xd800|((last-d+2)>>1));lit(d-4,2,d+0x80,ROM+table);
    seq(d-2,0x009b,0x58d3,0x469f);
    arms.forEach((x,i)=>w(table+4*i,ROM+x));
    const assets=[0x1800,0x1900,0x1a00,0x1b00].map(x=>x+n*0x40);
    for(const [i,a] of arms.entries()){
        const pool=d+0xa0+8*i;lit(a,3,pool,slot);
        if(i===0){
            h(a+2,0x469a);lit(a+4,1,pool+4,ROM+assets[i]);seq(a+6,0x22c0,0x6019);
        }else if(i===1){
            lit(a+2,1,pool+4,ROM+assets[i]);h(a+4,0x469a);br(a+6,arms[0]+6);
        }else{
            seq(a+2,0x469a,0x4652);lit(a+6,3,pool+4,ROM+assets[i]);h(a+8,0x6013);
        }
        b.fill(i*0x11,assets[i],assets[i]+32); // uniform is structurally valid
    }
    const prep=rom=>vramTileUploads(rom,banks),out=prep(b),plan=out.plans[0];
    assert.equal(plan.copies.length,4);assert.equal(out.dispatches[0].length,4);
    assert.deepEqual(plan.copies.map(x=>x.source),assets.map(x=>ROM+x));
    assert.ok(out.dispatches[0].every(x=>x.live.slot===slot&&x.live.carrier===3&&x.dst===dst&&x.n===32));
    for(const [at,value,width] of [[d-8,0x2b04,2],[arms[0]+8,0x6059,2],[p+2,0x3ab4,2],
        [d+0xac,0x040000d4,4],[d+0xbc,ROM+bankSource,4],[table+4,ROM+arms[0]+2,4]]){
        const m=Buffer.from(b);m["writeUInt"+(width*8)+"LE"](value,at);
        assert.equal(prep(m).plans.length,0);
    }
    const neighbor=Buffer.from(b);neighbor[assets[3]+32]^=0xa;
    assert.deepEqual(prep(neighbor).dispatches,out.dispatches);

    seq(p-26,0x22ac,0x005b,0x50f7);lit(p-20,3,p+0x80,0xffffe001);
    seq(p-18,0x83ab,0x84ab);lit(p-14,3,p+0x84,0x20004200);seq(p-12,0x3108,0x622b,0x0052);
    lit(p-6,3,p+0x88,slot);seq(p-4,0x50b1,0x3a39,0x6819);lit(p+2,0,p+0x8c,dst);
    h(p+4,0x3aff);bl(p+6,q);seq(p+10,0x003a,0x23a6,0x3a10,0x005b,0x50f2);
    const alt=prep(b);
    assert.deepEqual(alt.plans[0].copies.map(({link,source,dst,n})=>[link,source,dst,n]),
        assets.map(a=>[ROM+p+11,ROM+a,dst,32]));
    h(p+4,0x3afe);assert.equal(prep(b).plans.length,0);
    // The same retained producers can feed a separate overlay. This
    // variant names the count directly instead of subtracting it.
    b.fill(0,p-26,p+30);
    seq(p-8,0x683b,0x932d);lit(p-4,3,p+0x88,slot);
    seq(p-2,0x2220,0x6819);lit(p+2,0,p+0x8c,dst);bl(p+4,q);
    h(p+8,0x2280);lit(p+10,3,p+0x90,0x5070);seq(p+12,0x81b3,0x82b3);
    lit(p+16,3,p+0x94,0x02000200);h(p+18,0x6133);
    const overlay=prep(b);
    assert.deepEqual(overlay.plans[0].copies.map(({link,source,dst,n})=>[link,source,dst,n]),
        assets.map(a=>[ROM+p+9,ROM+a,dst,32]));
    assert.ok(overlay.dispatches[0].every(x=>x.live.slot===slot&&x.live.carrier===3));
    for(const [at,value,width] of [[p-2,0x2240,2],[p,0x6818,2],[p+14,0x82b2,2],
        [p+0x88,slot+4,4],[p+0x8c,dst+1,4],[d+0xa4,ROM+p+0x90,4]]){
        const bad=Buffer.from(b);bad["writeUInt"+(width*8)+"LE"](value,at);
        assert.equal(prep(bad).plans.length,0,"invalid overlay");
    }
    const after=Buffer.from(b);
    after[assets[1]+32]=0x71;
    assert.deepEqual(prep(after).dispatches,overlay.dispatches,"next tile is not part of transfer");
    // A framed draw continuation can reuse the same closed producer.
    b.fill(0,p-26,p+0x30);
    const draw=p+0x100;
    h(p-6,0x2400);lit(p-4,3,p+0x88,slot);seq(p-2,0x2220,0x6819);
    lit(p+2,0,p+0x8c,dst);bl(p+4,q);bl(p+8,draw);
    seq(p+12,0x2d00,0xd127,0x22a6);lit(p+18,3,p+0x98,0x03000000);
    seq(p+20,0x681b,0x0112,0x589a,0x2a04);
    seq(draw,0xb5f0,0x4657,0x46de,0x464e,0x4645,0xb5e0);
    const dialog=prep(b);
    assert.deepEqual(dialog.plans[0].copies.map(({link,source,dst,n})=>[link,source,dst,n]),
        assets.map(a=>[ROM+p+9,ROM+a,dst,32]));
    // The dialog table must not replace or consume slots in previously
    // admitted dispatches. Reuse the four proven assets with distinct links.
    const isolated=Buffer.alloc(0x6000);b.copy(isolated);
    const clone=(at)=>{
        b.copy(isolated,at-8,p-8,p+28);
        b.copy(isolated,at+0x88,p+0x88,p+0x9c);
        b.copy(isolated,at+0x100,draw,draw+12);
        const emitBL=(loc,target)=>{
            const delta=(target-loc-4)>>1;
            isolated.writeUInt16LE(0xf000|((delta>>11)&2047),loc);
            isolated.writeUInt16LE(0xf800|(delta&2047),loc+2);
        };
        emitBL(at+4,q);emitBL(at+8,at+0x100);
    };
    // Keep established caller as an overlay and add a fifth distinct tile
    // to the switch. The fallback remains one of the proved arms.
    const keep=0x2600, extra=d+0x68, extraPool=d+0xc0, extraAsset=0x1d00+n*0x40;
    // Copy the current dialog out of the original slot before restoring it.
    isolated.fill(0,p-26,p+0x30);
    clone(keep);
    b.fill(0,p-26,p+0x30);
    seq(p-8,0x683b,0x932d);lit(p-4,3,p+0x88,slot);
    seq(p-2,0x2220,0x6819);lit(p+2,0,p+0x8c,dst);bl(p+4,q);
    h(p+8,0x2280);lit(p+10,3,p+0x90,0x5070);seq(p+12,0x81b3,0x82b3);
    lit(p+16,3,p+0x94,0x02000200);h(p+18,0x6133);
    b.copy(isolated,p-26,p-26,p+0x30);
    b.copy(isolated,p+0x88,p+0x88,p+0x98);
    isolated.writeUInt16LE(0x2b04,d-8);
    isolated.writeUInt16LE(0xd800|((extra-d+2)>>1),d-6);
    isolated.writeUInt16LE(0x4b00|((extraPool-((extra+4)&~3))/4),extra);
    isolated.writeUInt16LE(0x469a,extra+2);isolated.writeUInt16LE(0x4652,extra+4);
    isolated.writeUInt16LE(0x4b00|((extraPool+4-((extra+10)&~3))/4),extra+6);
    isolated.writeUInt16LE(0x6013,extra+8);
    isolated.writeUInt32LE(slot,extraPool);isolated.writeUInt32LE(ROM+extraAsset,extraPool+4);
    isolated.writeUInt32LE(ROM+extra,table+16);
    const pair=prep(isolated);
    assert.deepEqual(pair.dispatches.map(x=>x.length),[5,5]);
    const legacy=pair.dispatches[0];
    // Inline shadow-update consumer, independently placed after one
    // legacy and one framed-dialog route. All source refs remain shared.
    const both=Buffer.from(isolated),shadow=0x2800,
        shadowLit=0x03004300+n*0x80,put=(a,...ops)=>ops.forEach((op,j)=>both.writeUInt16LE(op,a+2*j)),
        l=(a,reg,pool,value)=>{put(a,0x4800|(reg<<8)|((pool-((a+4)&~3))>>2));both.writeUInt32LE(value>>>0,pool);};
    put(shadow-12,0x6023,0x7013,0xab30,0x930e);
    l(shadow-4,3,shadow+0x60,slot);put(shadow-2,0x2220,0x6819);
    l(shadow+2,0,shadow+0x64,dst);
    const delta=(q-shadow-8)>>1;put(shadow+4,0xf000|((delta>>11)&2047),0xf800|(delta&2047));
    l(shadow+8,4,shadow+0x68,shadowLit);l(shadow+10,3,shadow+0x6c,0xfffffcff);
    put(shadow+12,0x8922,0x401a,0x2380,0x009b,0x4313,0x8123,0xab32,0x9330);
    const withShadow=prep(both);
    assert.deepEqual(withShadow.dispatches[0],legacy);
    assert.deepEqual(withShadow.dispatches.map(x=>x.length),[5,10]);
    assert.ok(withShadow.dispatches[1].filter(x=>x.link===ROM+shadow+9)
        .every(x=>x.live.carrier===3&&x.live.slot===slot&&x.dst===dst&&x.n===32));
    assert.equal(withShadow.dispatches[1].filter(x=>x.link===ROM+shadow+9).length,5);
    for(const [a,v,size] of [[shadow-2,0x2221,2],[shadow+0x68,0x040000d4,4],[shadow+0x6c,0xfffffdff,4],
        [shadow+22,0x812b,2],[shadow+0x60,slot+4,4],[shadow+0x64,dst+1,4]]){
        const bad=Buffer.from(both);bad["writeUInt"+(size*8)+"LE"](v>>>0,a);
        assert.deepEqual(prep(bad).dispatches,pair.dispatches);
    }

    // Start with a clean template copy of the dialog saved before the overlay.
    const template=Buffer.from(isolated);
    function duplicateDialog(at){
        template.copy(isolated,at-8,keep-8,keep+28);
        template.copy(isolated,at+0x88,keep+0x88,keep+0x9c);
        template.copy(isolated,at+0x100,keep+0x100,keep+0x10c);
        for(const [loc,target] of [[at+4,q],[at+8,at+0x100]]){
            const delta=(target-loc-4)>>1;
            isolated.writeUInt16LE(0xf000|((delta>>11)&2047),loc);
            isolated.writeUInt16LE(0xf800|(delta&2047),loc+2);
        }
    }
    for(let j=0;j<6;j++)duplicateDialog(0x3000+j*0x140);
    const capped=prep(isolated);
    assert.deepEqual(capped.dispatches[0],legacy,"legacy rows stay exact when dialog exceeds per-copier row quota");
    assert.equal(capped.dispatches[1].length,30);
    assert.ok(capped.dispatches[1].every(x=>x.link!==ROM+0x3000+5*0x140+9),"no partial overflow group");
    for(let j=6;j<8;j++)duplicateDialog(0x3000+j*0x140);
    assert.deepEqual(prep(isolated).dispatches,[legacy],"too many dialog proofs drop only the new family");
    b.set(template.subarray(keep-8,keep+28),p-8);
    b.set(template.subarray(keep+0x88,keep+0x9c),p+0x88);
    // Restore the exact original relative calls while retaining the negative fixture.
    bl(p+4,q);bl(p+8,draw);
    for(const [at,value,width] of [[p-2,0x221f,2],[p+8,0x46c0,2],[draw,0xb570,2],
        [p+0x98,0x03000004,4],[d+0xa4,ROM+draw,4],[p+0x8c,0x06017001,4]]){
        const bad=Buffer.from(b);bad["writeUInt"+(width*8)+"LE"](value,at);
        assert.equal(prep(bad).plans.length,0,"invalid dialog source, continuation or destination");
    }
}
console.log("PASS relocated closed skin tile publishers, owner, alternate arithmetic, overlay and neighbor guards");
