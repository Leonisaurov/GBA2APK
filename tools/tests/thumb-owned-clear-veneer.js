"use strict";
const assert=require("node:assert/strict");
const {proveOwnedClearVeneer}=require("../thumb-owned-clear-veneer");
const {prepare}=require("../thumb-scene-methods");
const {translateThumb}=require("../arm");
const ROM=0x08000000;

function fixture(i){
    const rom=Buffer.alloc(0x2400),ctor=0x200+0x40*i,alloc=0x430,veneer=0x610+4*i,
        child=0x700+0x30*i,source=0x1600+0x100*i,dest=0x03000500+0x400*i,
        clear=0x20+4*i,wrapper=0x100+4*i,bytes=64+4*i,object=0x02002200+128*i,
        parent=0x1200+0x80*i,point=parent+0x40,rtti=0x1400,
        type=rtti+40,subtype=rtti+64,method=0xf00+i*8,site=0xb40+i*8,thunk=site+0x40,tail=site+0xb0;
    const h=(p,x)=>rom.writeUInt16LE(x,p),w=(p,x)=>rom.writeUInt32LE(x>>>0,p),
        seq=(p,...ops)=>ops.forEach((x,j)=>h(p+2*j,x));
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    const b=(p,t)=>h(p,0xe000|(((t-p-4)>>1)&2047));
    const lit=(p,r,q,val)=>{h(p,0x4800|(r<<8)|((q-((p+4)&~3))>>2));w(q,val);};
    const wordLane=(base,off,ops)=>ops.forEach((x,j)=>w(base+off+4*j,x));

    // This synthetic bank uses a known complete compiler implementation,
    // moved independently of both the veneer and its calling constructor.
    wordLane(source,clear,[
        0xe3510008,0xba000024,0xe2603004,0xe1b03f83,0x44c02001,0x42411001,0x24c02001,0x24c02001,0x22411002,
        0xe1a02c02,0xe1822422,0xe1822822,0xe1a03002,0xe3510040,0xba00000c,0xe92d03f0,0xe1a04002,
        0xe1a05003,0xe1a06002,0xe1a07003,0xe1a08002,0xe1a09003,0xe2511020,0xa8a003fc,0xcafffffc,
        0xe8bd03f0,0x012fff1e,0xe2811020,0xe2511008,0xa8a0000c,0xcafffffc,0x012fff1e,0xe2911004,
        0xa4802004,0x012fff1e,0xe1b01f81,0x20c020b2,0x44c02001,0xe12fff1e,
        0xe2511001,0xa4c02001,0xcafffffc,0xe12fff1e,
    ]);
    wordLane(source,wrapper,[0xe1a03001,0xe1a01002,0xe1a02003,0xe92d4001,
        0xeb000000|(((clear-wrapper-24)>>2)&0xffffff),0xe8bd4001,0xe12fff1e]);
    w(veneer,0xe7fd4778);w(veneer+4,0xe51ff004);w(veneer+8,dest+wrapper);
    const instructions=[...[...Array(43).keys()].map(j=>clear+j*4),
        ...[...Array(7).keys()].map(j=>wrapper+j*4)].map(offset=>({offset,width:4,thumb:false}));
    const bank={source:ROM+source,dest,bytes:0x180,entryPoints:[dest+wrapper],instructions};

    seq(alloc,0xb510,0x1e04,0xd100,0x3401,0x0020);bl(alloc+10,method+8);
    seq(alloc+14,0x2800,0xd002,0xbc10,0xbc02,0x4708);
    seq(child,0xb570,0x0006,0x000d,0x1a54,0x2c0a,0xd814,0x6800,0x2c01,0xd012,
        0x2c00,0xd110,0x2300,0x6074,0x5503,0xbc70,0xbc01,0x4700);
    seq(ctor,0xb5f0,0x2500|(bytes>>1),0x46c6,0x006d,0xb500,0x0028);bl(ctor+12,alloc);
    seq(ctor+16,0x0004,0x002a,0x2100);bl(ctor+22,veneer);
    lit(ctor+26,3,ctor+104,ROM+parent);
    seq(ctor+28,0x6023,0x0023,0x3318,0x6123,0x0020,0x3010,0x2101,0x000a,0x2300);
    bl(ctor+46,child);lit(ctor+50,3,ctor+108,ROM+point);
    seq(ctor+52,0x0020,0x6023,0xbc80,0x46b8,0xbcf0,0xbc02,0x4708);

    for(const [v,t] of [[parent,type],[point,subtype]]){
        w(v-8,0);w(v-4,ROM+t);w(t,ROM+0x100);w(t+4,ROM+t+12);
        w(t+8,ROM+(t===type?rtti:type));rom.write(t===type?"4Base":"7Derived",t+12,"ascii");
        for(let j=0;j<11;j++)w(v+j*4,ROM+method+1);
    }
    w(rtti,ROM+0x100);w(rtti+4,ROM+rtti+12);rom.write("5Grand",rtti+12,"ascii");
    seq(method,0xb510,0x4770);

    seq(site-40,0x465b,0x6998,0x2800,0xd003,0x6803,0x6a9b);bl(site-28,thunk);
    seq(site-24,0x69a3,0x2b00,0xd100,0x46c0,0x0020,0x69e3,0x3010);b(site-18,tail);bl(site-10,thunk);
    bl(tail,method);seq(tail+4,0x2107);bl(tail+6,method);b(tail+10,tail-16);
    seq(site-6,0x465b,0x6198,0x6803,0x68db);bl(site+2,thunk);
    h(thunk,0x4718);
    return {rom,ctor,veneer,child,source,dest,clear,wrapper,bank,bytes,object,parent,point,type,subtype,method,site,thunk,alloc,h,w};
}
for(const i of [0,1,2]){
    const q=fixture(i),{rom,ctor,veneer,child,source,dest,clear,wrapper,bank,bytes,object,point,type,subtype,method,site,h,w}=q;
    // Decode the constructor through the independent CPU translator. Its
    // generated ARM equivalent must be MOVS r5,r5,LSL #1, not an extent
    // copied from the ownership recognizer.
    const dp=translateThumb(rom.readUInt16LE(ctor+6),ROM+ctor+6,0);
    assert.equal(dp, "gba_dp(0xe1b55085, &CPSR);");
    assert.equal((rom.readUInt16LE(ctor+2)&255)<<((0xe1b55085>>7)&31),bytes);
    const args={receiver:{ownedOffset:0},fill:0,bytes,extent:bytes};
    const prove=(b=[bank],a=args)=>proveOwnedClearVeneer(rom,veneer,b,a);
    assert.deepEqual(prove(),{veneer,entry:dest+wrapper,callee:dest+clear,
        source:ROM+source+clear,bytes});
    for(const a of [{receiver:{ownedOffset:4}},{fill:128},{bytes:bytes-4},{extent:bytes+4}])
        assert.equal(prove([bank],{...args,...a}),null);
    const plan=()=>prepare(rom,[bank]).sites.get(ROM+site);
    const m=plan();
    assert.deepEqual([...m.targets],[ROM+method+1]);
    assert.equal(prepare(rom,[bank]).sites.has(ROM+site-30),false);
    const generate=new Function("g","R",m.code),owner=0x03006100;
    const regs=[];regs[0]=object;regs[3]=ROM+point;regs[11]=owner;
    const invoke=(obj,parent,pointWord,word)=>{regs[0]=obj;regs[11]=parent;regs[3]=pointWord;
        generate({rw:p=>p===owner+24?word:p===object?ROM+point:77},regs);return regs[3];};
    assert.equal(invoke(object,owner,ROM+point,object),ROM+method+1);
    for(const a of [[object+4,owner,ROM+point,object],[object,owner+1,ROM+point,object],
        [object,owner,ROM+point+4,object],[object,owner,ROM+point,object+4],
        [0x02040000-bytes+4,owner,ROM+point,0x02040000-bytes+4]])
        assert.equal(invoke(...a),77);
    for(const [p,width,x] of [
        [veneer,4,0xe7fd4770],[veneer+8,4,dest+wrapper+1],
        [source+wrapper+20,4,0xe8bd4002],[source+clear+0x90,4,0xe1a01000],
        [ctor+6,2,0x00ad],[ctor+28,2,0x6063],[ctor+44,2,0x2301],[child+24,2,0x601c],
        [subtype+8,4,ROM+type-40],[site,2,0x689b],
    ]){
        const old=width===2?rom.readUInt16LE(p):rom.readUInt32LE(p);
        (width===2?h:w)(p,x);
        assert.equal(plan(),undefined);
        (width===2?h:w)(p,old);
    }
    assert.equal(prove([{...bank,instructions:bank.instructions.slice(1)}]),null);
    assert.equal(prove([{...bank,entryPoints:[]}]),null);
    assert.equal(prove([bank,{...bank,dest:dest+clear+8,bytes:8}]),null);
    assert.equal(prove([bank,{...bank,dest:dest+wrapper+4,bytes:8}]),null);
}
console.log("PASS owned cold-clear and slot +12: 3 relocations and 69 refused provenance cases");

for(const i of [0,1,2]){
    const {rom,ctor,bytes,object,parent,point,method,thunk,alloc,bank,h,w}=fixture(i);
    const at=method+0x78,leaf=0x1b20+0x140*i,finish=leaf+0x50+6*i;
    const seq=(p,...ops)=>ops.forEach((x,j)=>h(p+2*j,x));
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    w(point+44,ROM+leaf+1);w(parent+44,0);
    seq(method,0xb5f0,0x46de,0x4657,0x464e,0x4645,0xb5e0,0x2260,0xb08b,0x46c0,0x0006);
    bl(at-16,thunk); seq(at-12,0xab04,0x469b,0x0037,0x6833,0x0031,0x4658,0x6adb);
    bl(at+2,thunk); seq(at+6,0x6a74,0x3724,0x42bc,0xd006);
    seq(leaf,0xb570,0x0005,0xb090,0x2008);bl(leaf+8,alloc);
    seq(finish,0x60ac,0x6044,0x466c,0x3664,0x6006,0x900f,0x606d,0x602d,0x200c);
    bl(finish+18,alloc);seq(finish+22,0xcc08,0x0029,0x6083);bl(finish+28,alloc);
    seq(finish+32,0x68ab,0x3301,0x60ab,0xab10,0x429c,0xd1f1,0x0028,0xb010,0xbc70,0xbc02,0x4708);
    const plan=()=>prepare(rom,[bank]).sites.get(ROM+at),route=plan();
    assert.deepEqual([...route.targets],[ROM+leaf+1]);
    const dispatch=new Function("R","g",route.code),sp=0x03006400;
    const active=(receiver,subject,out,anchor,stack,vptr,actual)=>{
        const R=[];R[3]=vptr;R[6]=receiver;R[1]=subject;R[0]=out;R[11]=anchor;R[13]=stack;
        const reads=[];
        dispatch(R,{rw:k=>{reads.push(k);return k===receiver?actual:77;}});
        return {dest:R[3],reads};
    };
    const ok=[object,object,sp+16,sp+16,sp,ROM+point,ROM+point];
    assert.deepEqual(active(...ok),{dest:ROM+leaf+1,reads:[object]});
    for(const [slot,value] of [[1,object+4],[2,sp+12],[3,sp+20],[4,sp+1],[4,0x03007fe0],
        [5,ROM+point+4],[6,ROM+point+4]]){
        const bad=ok.slice();bad[slot]=value;
        assert.equal(active(...bad).dest,77);
    }
    assert.deepEqual(active(sp+32,sp+32,sp+16,sp+16,sp,ROM+point,ROM+point),
        {dest:77,reads:[ROM+point+44]});
    const edge=0x02040000-bytes+4;
    assert.equal(active(edge,edge,sp+16,sp+16,sp,ROM+point,ROM+point).dest,77);
    for(const [p,value,width] of [
        [parent+44,ROM+leaf+1,4],[point+44,ROM+leaf,4],[point+44,ROM+method+1,4],
        [at-12,0xab05,2],[at-4,0x0039,2],[at,0x6a9b,2],[thunk,0x4708,2],
        [leaf+2,0x000d,2],[finish+12,0x606c,2],[finish+32,0x68a3,2],[ctor+28,0x6063,2],
    ]){
        const old=width===2?rom.readUInt16LE(p):rom.readUInt32LE(p),put=width===2?h:w;
        put(p,value);assert.equal(plan(),undefined);put(p,old);
    }
}
console.log("PASS inherited +44 builder: 3 relocations and 60 refusals, with no builder replacement");
