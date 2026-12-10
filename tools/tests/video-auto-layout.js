"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),os=require("node:os");
const v=require("../video-lowering");
const BASE=0x08000000;
function fixture(shift,eight){
    const b=Buffer.alloc(0xd00),high=0x100+shift,low=0x190+shift,call=0x250+shift,loader=0x350+shift;
    const src=0x600+shift,palette=src+0x100;
    const h=(a,x)=>b.writeUInt16LE(x,a),w=(a,x)=>b.writeUInt32LE(x,a);
    function lit(at,r,slot,value){
        h(at,0x4800|(r<<8)|((slot-((at+4)&~3))>>2));w(slot,value);
    }
    function seq(at,values){values.forEach((x,i)=>h(at+i*2,x));}
    seq(high,[0,0,0,0x5242,0x3102,0x2281,0x5242,0x3102,0x2284,0x3102,0x5242,
        0x211f,0x7241,0x211e,0x72c1,0x211d,0x7341,0x211c,0x73c1]);
    lit(high,0,high+0x4c,0x04000000);lit(high+2,1,high+0x50,0x108);lit(high+4,2,high+0x54,0xeedb);
    seq(low,[0,0x210f,0x7041,eight?0x2181:0x2101,0x7201,0,0x2108,0x7281,0x7301,0x7381]);
    lit(low,0,low+0x20,0x04000000);lit(low+10,0,low+0x24,0x04000000);
    seq(loader,[0xb500,0xb430,0x1c04,0x1c0d,0x8820,0x2800,0xd109,0x8860,0x0080,0x2100,0x3404,
        0x4288,0xd004,0x5862,0x506a,0x3104,0xe7f9,0xe7ff,0xbc30,0xbc01,0x4700]);
    for(const [at,pointer,dst] of [[call,src,0x06000000],[call+0x40,palette,0x05000000]]){
        lit(at,0,at+0x14,BASE+pointer);lit(at+2,1,at+0x18,dst);lit(at+4,3,at+0x1c,BASE+loader);
        seq(at+6,[0x469e,0xf800]);h(pointer,0);h(pointer+2,16);
    }
    h(src+4,0x2327);h(palette+4,0x7c1f);
    return {b,high,low,call,loader,src,palette,h,w};
}
for(const [shift,eight] of [[0,true],[0x100,false]]){
    const t=fixture(shift,eight), plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    assert.deepEqual(plan.records.map(r=>r.kind),[eight?"tiles8":"tiles4","palette"]);
    assert.deepEqual(plan.records[0].layout,{mode:0xf00,cfg:[eight?0x1f81:0x1f01,0x1e08,0x1d08,0x1c08]});
    assert.equal(plan.records[1].layout,undefined);
    const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"auto-video-"));
    try{
        v.emit(tmp,t.b,plan.records);
        const java=fs.readFileSync(path.join(tmp,"NativeVideo.java"),"utf8");
        assert(java.includes("(g.rh(0x04000000)&0x0f07)==0xf00"));
        assert(java.includes("(g.rh(0x4000008)&0xdf8c)=="+(eight?"0x1f80":"0x1f00")));
    }finally{fs.rmSync(tmp,{recursive:true,force:true});}
}
for(const mutate of [
    t=>t.h(t.high+24,0x7201),  // wrong BG map write
    t=>t.h(t.low+16,0x7201),  // wrong BG low write
    t=>t.w(t.low+0x24,0x04000004),
    t=>t.h(t.call+6,0x4686), t=>t.h(t.call+8,0xf801),
    t=>t.w(t.call+0x18,0x06000002), t=>t.w(t.call+0x14,BASE+t.src+2),
    t=>t.h(t.src,1),t=>t.h(t.src+2,0xffff),
]){
    const t=fixture(0,true);mutate(t);
    const plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    assert.deepEqual(plan.records.map(r=>r.kind),["palette"]);
}
console.log("PASS auto packed video: two relocated LCD layouts, exact consumer/palette, 9 negative controls");
function mapFixture(shift,index){
    const t=fixture(shift,true),at=t.call+0x90,table=t.src+0x180,src=t.src+0x200;
    const lit=(p,r,q,n)=>{t.h(p,0x4800|(r<<8)|((q-((p+4)&~3))>>2));t.w(q,n);};
    lit(at,0,at+0x18,BASE+src);lit(at+2,1,at+0x1c,BASE+table);
    t.h(at+4,0x6809|(index<<6));lit(at+6,3,at+0x20,BASE+t.loader);
    t.h(at+8,0x469e);t.h(at+10,0xf800);
    for(let i=0;i<4;i++)t.w(table+4*i,0x0600f800-0x800*i);
    t.h(src,0);t.h(src+2,128);
    return {...t,at,table,mapSrc:src};
}
for(const [shift,index] of [[0,0],[0x100,2]]){
    const t=mapFixture(shift,index),plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    const record=plan.records.find(r=>r.src===BASE+t.mapSrc);
    assert.equal(record.kind,"map");assert.equal(record.dest,0x0600f800-0x800*index);
}
for(const mutate of [
    t=>t.h(t.at+4,0x6909), // neighboring slot 4
    t=>t.w(t.table+12,0x0600d800), // wrong unselected entry invalidates entire table
    t=>t.w(t.table,0x0600f000),
    t=>t.h(t.mapSrc+2,513), // more than one map
    t=>t.h(t.at+4,0x6808), // wrong receiving register
]){
    const t=mapFixture(0,0);mutate(t);
    const plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    assert(!plan.records.some(r=>r.src===BASE+t.mapSrc),"must not admit mutated map call");
}
console.log("PASS auto video map tables: 2 relocated offset variants and 5 rejected controls");
function sequentialTiles(shift,eight){
    const t=fixture(shift,eight),first=0x400+shift,second=first+0x58;
    const addSrc=t.src+0x180,endSrc=t.src+0x280;
    const lit=(p,r,q,n)=>{t.h(p,0x4800|(r<<8)|((q-((p+4)&~3))>>2));t.w(q,n);};
    const seq=(p,ops)=>ops.forEach((op,i)=>t.h(p+2*i,op));
    for(const [at,extra,final] of [[first,false,addSrc],[second,true,endSrc]]){
        lit(at,0,at+0x30,BASE+t.src);seq(at+2,[0x8840,0x0080]);
        lit(at+6,1,at+0x34,0x06000000);t.h(at+8,0x1809);
        let p=at+10;
        if(extra){lit(p,0,at+0x38,BASE+addSrc);seq(p+2,[0x8840,0x0080,0x1809]);p+=8;}
        lit(p,0,at+0x3c,BASE+final);lit(p+2,3,at+0x40,BASE+t.loader);
        seq(p+4,[0x469e,0xf800]);
    }
    t.h(addSrc,0);t.h(addSrc+2,24);t.h(endSrc,0);t.h(endSrc+2,16);
    if(eight)t.h(addSrc+2,32);
    return {...t,first,second,addSrc,endSrc};
}
for(const [shift,eight] of [[0,true],[0x100,false]]){
    const t=sequentialTiles(shift,eight),plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    const a=plan.records.find(r=>r.src===BASE+t.addSrc),b=plan.records.find(r=>r.src===BASE+t.endSrc);
    assert(a&&b);assert.equal(a.dest,0x06000040);assert.equal(b.dest,0x06000040+(eight?128:96));
}
for(const [i,mutate] of [
    t=>t.h(t.first+4,0x0040), // wrong shift
    t=>t.w(t.first+0x30,BASE+t.palette), // no exact owned prior at that destination
    t=>t.w(t.first+0x34,0x06000004), // bogus cursor base
    t=>t.h(t.call+6,0x4686), // prior loses its verified caller
    t=>t.w(t.second+0x38,BASE+t.endSrc), // different second prefix
    t=>t.h(t.addSrc+2,17), // crosses tile alignment
].entries()){
    const t=sequentialTiles(0,true);mutate(t);
    const plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    assert(!plan.records.some(r=>r.src===BASE+t.endSrc),"must not admit mutated " +i);
}
console.log("PASS auto video sequential tile destinations: two relocated layouts and six rejected cursor proofs");
function interiorMap(shift,index,delta){
    const t=mapFixture(shift,index),at=t.at;
    const lit=(p,r,q,n)=>{t.h(p,0x4800|(r<<8)|((q-((p+4)&~3))>>2));t.w(q,n);};
    lit(at+6,2,at+0x24,delta);t.h(at+8,0x1889);
    lit(at+10,3,at+0x20,BASE+t.loader);t.h(at+12,0x469e);t.h(at+14,0xf800);
    return t;
}
for(const [shift,index,delta] of [[0,1,0x34c],[0x100,3,0x448]]){
    const t=interiorMap(shift,index,delta),plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    const entry=plan.records.find(r=>r.src===BASE+t.mapSrc);
    assert.equal(entry.dest,0x0600f800-0x800*index+delta);
    assert.equal(entry.kind,"map");
}
for(const mutate of [
    t=>t.w(t.at+0x24,0x34e), t=>t.w(t.at+0x24,0x800), t=>t.w(t.at+0x24,0x7fc),
    t=>t.h(t.at+8,0x18c9), t=>t.w(t.table+4,0x0600f800),
]){
    const t=interiorMap(0,1,0x34c);mutate(t);
    assert(!v.prepare(t.b,v.discover(t.b),{verifyLayout:true}).records.some(r=>r.src===BASE+t.mapSrc));
}
console.log("PASS auto video interior map destination: two relocated offsets and five rejected controls");
function indexedSource(shift,index){
    const t=interiorMap(shift,index,0x3cc),at=t.at,table=t.src+0x1c0;
    const slot=at+0x18;
    t.h(at-4,0x4900|((slot-(at&~3))>>2));t.w(slot,BASE+table);
    t.h(at-2,0x0080);t.h(at,0x5808);
    const stride=0x68;
    for(let i=0;i<5;i++){
        const p=t.mapSrc+i*stride;t.w(table+4*i,BASE+p);t.h(p,0);t.h(p+2,0x19);
    }
    return {...t,sourceTable:table,stride};
}
for(const [shift,index] of [[0,1],[0x100,3]]){
    const t=indexedSource(shift,index),tags=v.discover(t.b),plan=v.prepare(t.b,tags,{verifyLayout:true});
    const found=plan.records.filter(r=>r.src>=BASE+t.mapSrc);
    assert.equal(found.length,4);
    assert(found.every((r,i)=>r.src===BASE+t.mapSrc+i*t.stride&&r.dest===0x0600fbcc-index*2048&&r.kind==="map"));
    const java=plan.sites.get(BASE+t.at);
    assert(java.includes("R[0]==12")&&!java.includes("R[0]==16")&&java.endsWith("g.rw(R[1]+R[0]);"));
}
for(const mutate of [
    t=>t.h(t.at-2,0x0040), t=>t.h(t.at,0x580c), // wrong scale or destination register
    t=>t.w(t.sourceTable+12,BASE+t.mapSrc+4*t.stride), // gap
    t=>t.h(t.mapSrc+t.stride+2,0x18), // unequally sized
    t=>t.h(t.at+4,0x46c0), // missing destination-table dereference (not VRAM)
]){
    const t=indexedSource(0,1);mutate(t);
    const p=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    assert(!p.sites.has(BASE+t.at)&&!p.records.some(r=>r.src>=BASE+t.mapSrc));
}
console.log("PASS auto video source catalog: 4 equal maps, no fifth, two layouts and five rejected shapes");
function animatedTiles(shift,eight){
    const t=fixture(shift,eight),fun=0x490+shift,table=t.src+0x1c0,src=t.src+0x280;
    const lit=(p,r,q,n)=>{t.h(p,0x4800|(r<<8)|((q-((p+4)&~3))>>2));t.w(q,n);};
    const ops=[0xb500,0xb4f0,0,0x7c25,0x7c66,0x1c28,0x0080,0,0x583f,0x2f00,0xd102,
        0x2000,0x6120,0xe7f3,0x2e00,0xd104,0x1c38,0,0,0x469e,0xf800];
    ops.forEach((v,i)=>t.h(fun+2*i,v));
    lit(fun+4,4,fun+0x38,0x02000600);lit(fun+14,7,fun+0x3c,BASE+table);
    lit(fun+34,1,fun+0x40,0x06000200);lit(fun+36,3,fun+0x44,BASE+t.loader);
    for(let i=0;i<6;i++){
        const p=src+i*68;t.h(p,0);t.h(p+2,16);t.w(table+4*i,BASE+p);
    }
    t.w(table+20,0);t.w(table+24,BASE+src); // neighbor after sentinel
    return {...t,fun,table,frameSrc:src};
}
for(const [shift,eight] of [[0,true],[0x100,false]]){
    const t=animatedTiles(shift,eight),plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    const r=plan.records.filter(r=>r.src>=BASE+t.frameSrc);
    assert(r.length===5&&r.every((row,i)=>row.src===BASE+t.frameSrc+68*i&&row.kind===(eight?"tiles8":"tiles4")));
    const java=plan.sites.get(BASE+t.fun+16);
    assert(java.includes("R[0]==20 ? 0x0")&&!java.includes("R[0]==24")&&java.endsWith("g.rw(R[7]+R[0]);"));
}
for(const mutate of [
    t=>t.w(t.table+20,BASE+t.frameSrc),
    t=>t.h(t.fun+18,0x2e00), t=>t.h(t.fun+24,0x6160),
    t=>t.w(t.table+8,BASE+t.frameSrc+4*68),
    t=>t.h(t.frameSrc+68+2,15),
]){
    const t=animatedTiles(0,true);mutate(t);
    const p=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    assert(!p.sites.has(BASE+t.fun+16)&&!p.records.some(r=>r.src>=BASE+t.frameSrc));
}
console.log("PASS auto video animation catalog: 5 ordered frames and one sentinel in two layouts, 5 rejected controls");
function visibilityToggle(shift){
    const t=interiorMap(shift,1,0x34c),p=0x520+shift,literal=p+0x28;
    [0x4900|((literal-((p+4)&~3))>>2),0x2202,0x784b,0x4013,0x2b02,0xd001,0x220f,0xe000,0x220d,0x704a]
        .forEach((op,i)=>t.h(p+2*i,op));
    t.w(literal,0x04000000);return {...t,p,literal};
}
for(const shift of [0,0x100]){
    const t=visibilityToggle(shift),plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    assert.deepEqual(plan.records.find(r=>r.src===BASE+t.src).layout.alternatives,[0x0d00]);
    assert.equal(plan.records.find(r=>r.src===BASE+t.mapSrc).layout.alternatives,undefined,
        "map is typed only while its own background is enabled");
}
for(const mutate of [
    t=>t.h(t.p+16,0x220c), // unmatched bit change
    t=>t.h(t.p+10,0xd003), // wrong control flow
    t=>t.w(t.literal,0x04000004), // wrong MMIO
]){
    const t=visibilityToggle(0);mutate(t);
    const plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    assert.equal(plan.records.find(r=>r.src===BASE+t.src).layout.alternatives,undefined);
}
console.log("PASS auto video alternate displayed layers only for observed masks and identical resource kinds");
function stagedMap(shift,index){
    const t=mapFixture(shift,index),p=0x420+shift,key=0x4b0+shift,from=t.src+0x1c0;
    const lit=(at,r,q,n)=>{t.h(at,0x4800|(r<<8)|((q-((at+4)&~3))>>2));t.w(q,n);};
    const seq=(at,ops)=>ops.forEach((v,i)=>t.h(at+2*i,v));
    seq(p,[0xb4f0,0x2700,0,0,0x1c3e,0x00b6,0x2200,0,0,0x3010,0x5dc0,0x2800,0xd00b,
        0x59a0,0x2800,0xd008,0x59a9,0x2900,0xd005,0x5886,0x508e,
        0x3204,0x429a,0xd000,0xe7f9,0x3701,0x2f04,0xd000,0xe7e6,0xbcf0,0x4770]);
    lit(p+4,4,p+0x48,BASE+from);lit(p+6,5,p+0x4c,BASE+t.table);
    lit(p+14,3,p+0x50,512);lit(p+16,0,p+0x54,0x02000100);
    for(let i=0;i<4;i++)t.w(from+4*i,0x03000000+2048*i);
    t.w(t.at+0x1c,BASE+from);
    seq(key,[0,0x7800,0x2108,0x4008,0x2800,0xd105,0,0x2103,0x7041,0,0,0x469e,0xf800]);
    lit(key,0,key+0x30,0x04000130);lit(key+12,0,key+0x34,0x04000000);
    lit(key+18,0,key+0x38,BASE+t.palette);lit(key+20,3,key+0x3c,BASE+t.loader);
    return {...t,p,key,from};
}
for(const [shift,index] of [[0,2],[0x100,3]]){
    const t=stagedMap(shift,index),tags=v.discover(t.b),plan=v.prepare(t.b,tags,{verifyLayout:true});
    const r=plan.records.find(entry=>entry.src===BASE+t.mapSrc);
    assert.equal(r.kind,"map");assert.equal(r.dest,0x03000000+2048*index);assert.equal(r.layout.mode,0x0300);
    assert(tags.includes((0x0600f800-2048*index).toString(16).padStart(8,"0")));
}
for(const mutate of [
    t=>t.h(t.p+40,0x504e), t=>t.h(t.p+52,0x2f05),
    t=>t.w(t.p+0x50,508),t=>t.w(t.from+12,0x03001100),
    t=>t.w(t.table+8,0x0600d800),t=>t.w(t.key+0x30,0x04000132),
]){
    const t=stagedMap(0,2);mutate(t);
    assert(!v.prepare(t.b,v.discover(t.b),{verifyLayout:true}).records.some(r=>r.src===BASE+t.mapSrc));
}
console.log("PASS auto video staged maps: paired four-row copy loop and bounded length in two layouts, six negative controls");
function explicitRewrite(shift){
    const t=fixture(shift,true),setup=0x420+shift,assets=[0x750,0x800,0x890].map(p=>p+shift);
    const lit=(p,r,q,n)=>{t.h(p,0x4800|(r<<8)|((q-((p+4)&~3))>>2));t.w(q,n);};
    const seq=(p,ops)=>ops.forEach((v,i)=>t.h(p+2*i,v));
    seq(setup,[0,0x210f,0x7041,0x2102,0x7201,0x2100,0x7281,0x2103,0x7301,0x2101,0x7381,
        0,0x83c1,0x2100,0x8301]);
    lit(setup,0,setup+0x90,0x04000000);lit(setup+22,1,setup+0x94,0xfffd);
    const a=setup+30,b=a+10,c=b+18;
    lit(a,0,setup+0x98,BASE+assets[0]);lit(a+2,1,setup+0x9c,0x06000600);
    lit(a+4,3,setup+0xa0,BASE+t.loader);seq(a+6,[0x469e,0xf800]);
    for(const [i,at] of [b,c].entries()){
        const pool=setup+0xa4+i*24;
        lit(at,0,pool,BASE+assets[0]);seq(at+2,[0x8840,0x0080]);
        lit(at+6,1,pool+4,0x06000600);t.h(at+8,0x1809);
        let p=at+10;
        if(i){lit(p,0,pool+8,BASE+assets[1]);seq(p+2,[0x8840,0x0080,0x1809]);p+=8;}
        lit(p,0,pool+12,BASE+assets[i+1]);lit(p+2,3,pool+16,BASE+t.loader);
        seq(p+4,[0x469e,0xf800]);
    }
    assets.forEach(off=>{t.h(off,0);t.h(off+2,16);});
    return {...t,setup,a,nextCall:b,c,assets};
}
for(const shift of [0,0x100]){
    const t=explicitRewrite(shift),plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    const rows=t.assets.map(p=>plan.records.find(r=>r.src===BASE+p));
    assert(rows.every((r,i)=>r.kind==="tiles4"&&r.dest===0x06000600+i*64));
    assert.deepEqual(rows[0].layout.cfg,[0x1f02,0x1e00,0x1d03,0x1c01]);
}
for(const [mutation,wanted] of [
    [t=>t.h(t.setup+20,0x7281),0], [t=>t.w(t.setup+0x90,0x04000004),0],
    [t=>t.h(t.nextCall,0xe000),1], [t=>t.h(t.c+16,0x1849),2],
]){
    const t=explicitRewrite(0);mutation(t);
    const rows=v.prepare(t.b,v.discover(t.b),{verifyLayout:true}).records.filter(r=>t.assets.includes(r.src-BASE)&&r.layout?.cfg[0]===0x1f02);
    assert.equal(rows.length,wanted);
}
console.log("PASS explicit local BG rewrite and three adjacent loader calls in two layouts, four rejected boundaries");
function branchToSibling(shift,index){
    const t=mapFixture(shift,index),at=0x430+shift,sibling=t.mapSrc+4+128*4;
    const lit=(p,r,q,n)=>{t.h(p,0x4800|(r<<8)|((q-((p+4)&~3))>>2));t.w(q,n);};
    [0x2900,0xd109,0,0x8842,0x3201,0x0092,0x1880,0,0,0x469e,0xf800,0xe004,
        0,0,0,0x469e,0xf800].forEach((x,i)=>t.h(at+2*i,x));
    lit(at+4,0,at+0x48,BASE+t.mapSrc);
    lit(at+14,1,at+0x4c,0x06000000);lit(at+16,3,at+0x50,BASE+t.loader);
    lit(at+24,0,at+0x54,BASE+t.src);lit(at+26,1,at+0x58,0x06000000);
    lit(at+28,3,at+0x5c,BASE+t.loader);
    t.h(sibling,0);t.h(sibling+2,16);
    return {...t,at,sibling};
}
for(const [shift,index] of [[0,1],[0x100,3]]){
    const t=branchToSibling(shift,index),plan=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    const r=plan.records.find(row=>row.src===BASE+t.sibling);
    assert(r&&r.kind==="tiles8"&&r.dest===0x06000000&&r.count===16);
}
for(const mutate of [
    t=>t.h(t.at+2,0xd108), t=>t.h(t.at+8,0x3200),
    t=>t.h(t.mapSrc+2,129), t=>t.h(t.sibling+2,32),
    t=>t.w(t.at+0x58,0x06000040), t=>t.w(t.at+0x48,BASE+t.palette),
    t=>t.h(t.at+10,0x0052),
]){
    const t=branchToSibling(0,1);mutate(t);
    const p=v.prepare(t.b,v.discover(t.b),{verifyLayout:true});
    assert(!p.records.some(r=>r.src===BASE+t.sibling));
}
console.log("PASS adjacent packed source: exact prior map, sibling header and common alternate in two layouts; seven negative controls");
