"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),api=require("../bios-visual-lowering");
const dir=process.argv[2],ROM=0x08000000;
for(const [id,start,wrap,from] of [[0,0x280,0x420,0x610],[1,0x2c0,0x480,0x750]]){
    const b=Buffer.alloc(0xb00),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    const delta=id?116:0x17c,values=Array.from({length:9+6*id},(_,i)=>(0x3b+i*27+id)&255), pool=start+0x40;
    w(0,0xea00007e);b[0xb2]=0x96;
    w(0x200,0xe59f7000);w(0x204,0xe12fff17);w(0x208,ROM+start+1);
    lit(start,0,pool,ROM+from);
    if(id){h(start+2,0x1c29);h(start+4,0x3100|delta);}
    else {lit(start+2,1,pool+4,delta);h(start+4,0x186c);h(start+6,0x1c21);}
    const call=start+(id?6:8);bl(call,wrap);h(call+4,0x2765);h(call+6,0xe7fe);
    h(wrap,0xdf11);h(wrap+2,0x4770);
    w(from,(values.length<<8)|0x10);
    for(let i=0,p=from+4;i<values.length;i++){if(i%8===0)b[p++]=0;b[p++]=values[i];}
    const match=x=>[...api.veneers(x).values()].flatMap(a=>a.rows).filter(p=>p.plan.wramMember);
    assert.deepEqual(match(b).map(x=>[x.plan.source,x.plan.delta,x.link]),[[ROM+from,delta,ROM+call+5]]);
    for(const m of [
        x=>x.writeUInt16LE(id?0x3103:0x180c,start+4),
        x=>x.writeUInt16LE(0xdf12,wrap),x=>x.writeUInt32LE(ROM+from+1,pool),
        x=>x.writeUInt16LE(0x4800,start+2),x=>x.writeUInt8(0x11,from),
        x=>x.writeUInt8(0x80,from+4),x=>x.writeUInt32LE(ROM+start, pool)
    ]){const bad=Buffer.from(b);m(bad);assert.equal(match(bad).length,0);}
    const cellCall=start+0xb0,key=(cellCall+40)&~3,base=id?0x03001820:0x02034040,
        cell=6-id,offReg=4+id,disp=0x318+id*24;
    lit(cellCall,0,key,ROM+from);lit(cellCall+2,cell,key+4,base);
    h(cellCall+4,0x6801|(cell<<3));lit(cellCall+6,offReg,key+8,disp);
    h(cellCall+8,id?0x1841|(offReg<<3):0x1809|(offReg<<6));bl(cellCall+10,wrap);
    const slotPlan=rom=>match(rom).find(x=>x.link===ROM+cellCall+15)?.plan;
    assert.equal(slotPlan(b).memberSlot,base);assert.equal(slotPlan(b).delta,disp);
    for(const m of [x=>x.writeUInt32LE(0x06000100,key+4),x=>x.writeUInt16LE(0x1809,cellCall+8),
        x=>x.writeUInt16LE(0x6800|(cell<<3),cellCall+4),x=>x.writeUInt32LE(disp+1,key+8)]){
        const bad=Buffer.from(b);m(bad);assert.equal(slotPlan(bad),undefined);
    }
    fs.writeFileSync(`${dir}/wram-member-${id}.gba`,b);
    fs.writeFileSync(`${dir}/wram-member-${id}.expect`,[delta,ROM+from,...values,base,disp,ROM+wrap,ROM+cellCall+15].join(" ")+"\n");
}
console.log("PASS two EWRAM member LZ77 modes and 14 rejecting mutations");
for(const [id,loader,wrap,outer,arena] of [[0,0x360,0x500,0x240,0x03001120],[1,0x3a0,0x560,0x282,0x03002160]]){
    const b=Buffer.alloc(0xe00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const lit=(p,r,a,v)=>{h(p,0x4800|(r<<8)|((a-((p+4)&~3))/4));w(a,v);};
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+outer+1);
    const inner=loader+100,arenaSlot=loader+132;
    [0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x468a,0x0600,0x0e04,0x46a1,
        0x0417,0x0c3e,0x041b,0x0c1d,0x46a8].forEach((op,i)=>h(loader+i*2,op));
    h(loader+28,0xe000|((inner-20-loader-32)/2));
    lit(inner-20,0,arenaSlot,arena);
    [0x464a,0x0111,0x3004,0x1809,0x4642,0x0150,0x6809,0x1809,0x4650]
        .forEach((op,i)=>h(inner-18+2*i,op));
    bl(inner,wrap);h(inner+4,0xe7fe);
    h(wrap,0xdf11);h(wrap+2,0x4770);
    const cases=[];
    for(let n=0;n<2;n++){
        const p=outer+n*20,slot=(outer+60)&~3,src=0x740+0x100*n+0x20*id,bytes=(n+1)*32;
        lit(p,1,slot+4*n,ROM+src);h(p+2,0x2000|n);h(p+4,0x2200);h(p+6,0x2301);
        bl(p+8,loader);h(p+12,n?0xe7fe:0xe002);
        w(src,0x10|(bytes<<8));
        for(let i=0,q=src+4;i<bytes;i++){if(!(i&7))b[q++]=0;b[q++]=(61+n*47+i*13+id)&255;}
        cases.push([ROM+src,bytes]);
    }
    const match=rom=>api.veneers(rom).get(wrap*2+1)?.rows.filter(x=>x.plan.tileLoader)??[];
    assert.deepEqual(match(b).map(({link,plan})=>[link,plan.source,plan.data.length,plan.arena]),
        cases.map(([source,n])=>[ROM+inner+5,source,n,arena]));
    for(const [p,v] of [[loader+10,0x4682],[inner-10,0x464b],[outer+4,0x2201],[wrap,0xdf12]]){
        const bad=Buffer.from(b);bad.writeUInt16LE(v,p);
        assert.equal(match(bad).length,p===outer+4?1:0);
    }
    const rel=0x5e0+id*0x26,above=0x660+id*0x32,asset=0xb00+id*0x40,
        srcPool=(above+32)&~3,tileSize=32+id*32;
    [0xb500,0x0600,0x0e00,0x2200,0x2300].forEach((op,j)=>h(rel+2*j,op));
    bl(rel+10,loader);h(rel+14,0xbc01);h(rel+16,0x4700);
    lit(above,1,srcPool,ROM+asset);h(above+2,0x2000|id);bl(above+4,rel);
    w(asset,0x10|(tileSize<<8));
    for(let i=0,p=asset+4;i<tileSize;i++){if(!(i&7))b[p++]=0;b[p++]=(61+i*5+id)&255;}
    const admitted=rom=>match(rom).some(x=>x.plan.source===ROM+asset);
    assert.equal(admitted(b),true);
    for(const m of [x=>x.writeUInt16LE(0x2201,rel+6),x=>x.writeUInt16LE(0x4708,rel+16),
        x=>x.writeUInt16LE(0x2004,above+2),x=>x.writeUInt32LE(0x02031000,srcPool)]){
        const bad=Buffer.from(b);m(bad);assert.equal(admitted(bad),false);
    }
    fs.writeFileSync(`${dir}/tile-loader-${id}.gba`,b);
    fs.writeFileSync(`${dir}/tile-loader-${id}.expect`,[id,ROM+wrap,ROM+inner+5,arena,...cases.flat()].join(" ")+"\n");
}
console.log("PASS two relocated shared tile loaders, two streams each and rejecting mutations");
for(const [id,start,wrap,base] of [[0,0x240,0x500,0x06000500],[1,0x282,0x580,0x06001c00]]){
    const b=Buffer.alloc(0xc00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    const lit=(p,r,s,k)=>{h(p,0x4800|r<<8|((s-((p+4)&~3))/4));w(s,k);};
    const bl=(p,d)=>{const x=d-p-4;h(p,0xf000|((x>>12)&2047));h(p+2,0xf800|((x>>1)&2047));};
    const at=start+20,p=at+6,pool=(start+64)&~3,src=0x700+id*48,alt=0x880+id*48,bytes=32+8*id,reg=id?5:4;
    w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59f7000);w(0x204,0xe12fff10);w(0x208,ROM+start+1);
    lit(start,0,pool+8,ROM+alt);h(start+2,0xe008);
    lit(at,0,pool,ROM+src);lit(at+2,2,pool+4,base);
    h(at+4,0x1801|(id?(reg<<6)|(2<<3):(2<<6)|(reg<<3)));bl(p,wrap);h(p+4,0xe7fe);
    h(wrap,0xdf12);h(wrap+2,0x4770);
    for(const [i,q] of [src,alt].entries()){
        w(q,0x10|(bytes<<8));
        for(let j=0,k=q+4;j<bytes;j++){if(!(j&7))b[k++]=0;b[k++]=(j*9+id+36*i)&255;}
    }
    const rows=x=>(api.veneers(x).get(wrap*2+1)?.rows??[]).filter(r=>r.plan.vramBase);
    assert.deepEqual(rows(b).map(x=>[x.plan.source,x.plan.vramBase,x.plan.offsetReg]),[[ROM+src,base,reg],[ROM+alt,base,reg]]);
    for(const [pos,op,expected] of [[pool+4,base|1,0],[pool+4,0x02000000,0]]){
        const x=Buffer.from(b);x.writeUInt32LE(op,pos);assert.equal(rows(x).length,expected);
    }
    const badBranch=Buffer.from(b);badBranch.writeUInt16LE(0xe009,start+2);assert.equal(rows(badBranch).length,1);
    // Both directions, beyond the old local window. The caller's live
    // destination proof stays the same; the source must be defined in its
    // own branch predecessor rather than guessed from adjacent literals.
    const distant=start+(id?0xfe:-0x40),distantSlot=(start+84+0x100*id)&~3,extra=0x9a0+id*64;
    lit(distant,0,distantSlot,ROM+extra);
    h(distant+2,0xe000|(((at+2-(distant+6))>>1)&2047));
    w(extra,0x10|(bytes<<8));
    for(let j=0,k=extra+4;j<bytes;j++){if(!(j&7))b[k++]=0;b[k++]=(j*5+id+63)&255;}
    assert.deepEqual(rows(b).map(x=>x.plan.source),[ROM+src,ROM+alt,ROM+extra]);
    const malformed=Buffer.from(b);malformed.writeUInt16LE(0x2100,distant);
    assert.deepEqual(rows(malformed).map(x=>x.plan.source),[ROM+src,ROM+alt]);
    fs.writeFileSync(`${dir}/vram-base-${id}.gba`,b);
    fs.writeFileSync(`${dir}/vram-base-${id}.expect`,[id,ROM+wrap,ROM+p+5,base,reg,bytes,ROM+src,ROM+alt].join(" ")+"\n");
}
console.log("PASS two relinked VRAM destinations with branched LZ77 sources");
for(const [id,f,call,src] of [[0,0x480,0x260,0x703],[1,0x4a2,0x298,0x765]]){
    const b=Buffer.alloc(0xa00),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        slot=(call+18)&~3,size=3+id*4,read=f+76;
    const seq=(p,a)=>a.forEach((x,i)=>h(p+2*i,x));
    seq(f,[0xb530,0x1c05,0x1c2c,0x1c0b,0x2a0f,0xd919]);
    seq(read-14,[0x1c0c,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c01]);
    seq(read,[0x7818,0x7020,0x3301,0x3401,0x3a01,0x428a,0xd1f8,0x1c28,0xbd30]);
    const v=f-call-4;seq(call,[0xf000|((v>>12)&2047),0xf800|((v>>1)&2047)]);
    h(call-6,0x4900|((slot-((call-2)&~3))/4));w(slot,ROM+src);
    seq(call-4,[0xa803+id,0x2200|size]);
    const values=Array.from({length:size},(_,i)=>(i*79+id+52)&255);
    b.set(values,src);
    const proof=api.smallCopies(b);
    assert.deepEqual(proof.plans[0],[{source:ROM+src,link:ROM+call+5,values}]);
    assert.match(proof.sites.get(ROM+read),/NativeBiosVisual.smallCopy/);
    const throughSp=Buffer.from(b);
    throughSp.writeUInt16LE(0x4668,call-2);
    throughSp.writeUInt16LE(0x2200|size,call-4);
    assert.deepEqual(api.smallCopies(throughSp).plans,proof.plans);
    throughSp.writeUInt16LE(0x468f,call-2);
    assert.equal(api.smallCopies(throughSp).plans.length,0);
    const stack=Buffer.from(b),put=(p,v)=>stack.writeUInt16LE(v,p),spill=11+id;
    const ops=id?[0x466a,0x3228,0x9200|spill,0x4900,0x1c10,0x2200|size]:
        [0x4669,0x3118,0x9100|spill,0x4900,0x9800|spill,0x2200|size];
    ops.forEach((v,j)=>put(call-12+j*2,v));
    put(call-6,0x4900|((slot-((call-2)&~3))/4));
    assert.deepEqual(api.smallCopies(stack).plans,proof.plans);
    put(call-4,id?0x1c18:0x9800|((spill+1)&255));
    assert.equal(api.smallCopies(stack).plans.length,0);
    for(const m of [x=>x.writeUInt16LE(0x2210,call-2),x=>x.writeUInt16LE(0xa903,call-4),
        x=>x.writeUInt16LE(0x7018,read+2),x=>x.writeUInt32LE(ROM+read,slot)]){
        const bad=Buffer.from(b);m(bad);assert.equal(api.smallCopies(bad).sites.size,0);
    }
}
console.log("PASS guarded small by-value constants through the real byte tail");
{
    const b=Buffer.alloc(0x3000),h=(p,v)=>b.writeUInt16LE(v,p),w=(p,v)=>b.writeUInt32LE(v>>>0,p),
        f=0x480,read=f+76,n=108,seq=(p,a)=>a.forEach((x,i)=>h(p+2*i,x));
    seq(f,[0xb530,0x1c05,0x1c2c,0x1c0b,0x2a0f,0xd919]);
    seq(read-14,[0x1c0c,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c01]);
    seq(read,[0x7818,0x7020,0x3301,0x3401,0x3a01,0x428a,0xd1f8,0x1c28,0xbd30]);
    for(let j=0;j<n;j++){
        const q=0x600+32*j,p=q+6,v=f-p-4;
        seq(q,[0x4903,0x4668,0x2203,0xf000|((v>>12)&2047),0xf800|((v>>1)&2047)]);
        w(q+16,ROM+0x2000+4*j);
    }
    const restored=api.smallCopies(b).plans[0];
    assert.equal(restored.length,n);assert.equal(restored.at(-1).source,ROM+0x2000+4*(n-1));
}
