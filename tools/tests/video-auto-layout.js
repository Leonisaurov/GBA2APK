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
