"use strict";
const assert=require("node:assert/strict"),{prove:priorProof}=require("../script-map-movement-proof"),{prove,provePostDoor}=require("../script-paired-walk-proof"),B=0x08000000;
function fixture(z,short){
    const r=Buffer.alloc(8192),at=p=>B+z+p,H=(p,...v)=>v.forEach((x,i)=>r.writeUInt16LE(x,z+p+2*i)),
        W=(p,x)=>r.writeUInt32LE(x,z+p),V=(p,...v)=>v.forEach((x,i)=>r.writeUInt8(x,z+p+i)),
        L=(p,t)=>{const d=(t-p-4)>>1;H(p,0xf000|((d>>11)&2047),0xf800|(d&2047));},
        lit=(p,reg,slot,value)=>{H(p,0x4800+256*reg+((slot-((p+4)&~3))/4));W(slot,value);};
    const arena=0x02008400+z,id=23;
    H(0x154,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);L(0x16a,0x180);H(0x180,0x4708);
    H(0x200,0xb500,0x0600,0x0e00,0x0609,0x0e09,0x0612,0x0e12,0x28fe,0xd902);L(0x212,0x2c0);H(0x216,0xe001);L(0x218,0x220);
    H(0x220,0xb570,0x0600,0x0e05,0x0609,0x0e0c,0x0612,0x0e12,0x2100);
    lit(0x230,6,0x2b0,arena);
    H(0x232,0x00c8,0x1840,0x0080,0x1983,0x7818,0x07c0,0x2800,0xd00c,
        0x7a18,0x42a8,0xd109,0x7a58,0x42a0,0xd106,0x7a98,0x4290,0xd103,
        0x1c08,0xe007,0x6e38,0x0203,0x1c48,0x0600,0x0e01,0x290f,0xd9e5,0x2010,0xbc70,0xbc02,0x4708);
    H(0x300,0xb510,0x1c04);lit(0x304,2,0x340,at(0x600));
    H(0x306,0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,0x0092,0x1812,0x6812,0x1c20);
    L(0x31a,0x330);H(0x330,0x4710);
    for(const [a,k,row,index,dir] of [[0x400,0x420,0x700,5,2],[0x440,0x460,0x728,11,4]]){
        H(a,0xb530,0x1c04,0x1c0d,0x2200+dir,0x2300);L(a+10,0x500);H(a+14,0x1c20,0x1c29);L(a+18,k);
        H(a+22,0x0600,0x0e00,0xbc30,0xbc02,0x4708);
        H(k,0xb510,0x1c0c);L(k+4,0x540);H(k+8,0x0600,0x2800,0xd101,0x2000,0xe002,0x2002,0x8660,0x2001,0xbc10,0xbc02,0x4708);
        W(0x600+4*index,at(row));W(row,at(a)+1);W(row+4,at(k)+1);W(row+8,at(0x5a0)+1);
    }
    H(0x500,0xb5f0,0x4647,0xb480,0xb085,0x1c05,0x4688,0x1c1c,0x0612,0x0e12,0x0624,0x0e24,0x4669);
    H(0x540,0xb530,0x1c04,0x1c0d,0x1c28);L(0x548,0x580);
    H(0x54c,0x0600,0x2800,0xd101,0x2000,0xe00d,0x1c20);L(0x558,0x590);
    H(0x55c,0x7820,0x2108,0x4308,0x7020,0x1c2a,0x322c,0x7810,0x2140,0x4308,0x7010,0x2001,0xbc30,0xbc02,0x4708);
    H(0x5a0,0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770);
    lit(0xcc0+34,1,0xd20,0x03001000+z);
    H(0xcc0+36,0x680a,0x7951,0x7912);
    W(0xe00+4,at(0xa00));
    V(0x810,3);V(0x817,10);V(0x820,3,id,0);W(0x823,at(0xb00));V(0x827,10,0,0);
    W(0x900+12,at(0xcc0)+1);W(0x900+40,at(0xce0)+1);
    V(0xa00,1,0,1);W(0xa04,at(0xa40));W(0xa0c,at(0xa80));V(0xa40,id);
    const period=short?[5,5,11]:[11,5,5],count=short?8:9;
    V(0xb00,...Array.from({length:count},(_,i)=>period[i%3]),254);
    const request={apply:at(0x820),wait:at(0x827),runner:at(0x100),base:at(0x900),end:at(0x980),
      previous:{kind:"offline-structure-only",object:{id:255,resolver:at(0x200),highResolver:at(0x2c0),arena,slots:16,stride:36},
        task:{slots:16,stride:4},action:{dispatcher:at(0x300)},apply:{address:at(0x810),handler:at(0xcc0)+1},wait:{address:at(0x817),handler:at(0xce0)+1}},
      owner:{id,events:at(0xa00),objectRow:at(0xa40),coordinateRow:at(0xa80)},
      worldPlans:[{headerBegin:at(0xe00),groups:[0],records:[[0,at(0xa00)]],events:new Set([at(0xa00)]),
        objectRows:new Set([at(0xa40)]),coordinates:new Set([at(0xa80)])}]};
    return {r,at,H,W,V,L,lit,request,count,period};
}
let rejects=0;
for(const z of [0,0x300]){
    const source=()=>{
        const f=fixture(z,false),{r,at,H,W,V,L,request}=f;
        request.previous.movement={start:at(0xb20),end:at(0xb22)};
        const priorMap=priorProof(r,request,()=>false);
        assert.ok(priorMap);
        const call=0xf40,pop=0xf60,peek=0xf80;
        W(0x900+4*4,at(call)+1);H(call,0xb500);L(call+2,pop);H(call+6,0x2000,0xbc02,0x4708);
        H(pop,0xb510,0x1c04);L(pop+4,peek);H(pop+8,0x60a0,0xbc10,0xbc01,0x4700);
        H(peek,0xb500,0x1c02,0x7810,0x2800,0xd008,0x3801,0x7010,0x7811,0x0089,
            0x1c10,0x300c,0x1840,0x6800,0xe000,0x2000,0xbc02,0x4708);
        V(0xb40,3,23,0);W(0xb43,at(0xc00));V(0xb47,3,255,0);W(0xb4a,at(0xc40));V(0xb4e,10,0,0,4);
        const a=0x1000,k=0x1040,init=0x1080;
        W(0x600+4*19,at(0x760));W(0x760,at(a)+1);W(0x764,at(k)+1);W(0x768,at(0x5a0)+1);
        H(a,0xb530,0xb081,0x1c04,0x1c0d,0x2003);L(a+10,0x10d0);
        H(a+14,0x1c03,0x061b,0x0e1b,0x2004,0x9000,0x1c20,0x1c29,0x2203);
        L(a+30,init);H(a+34,0x1c20,0x1c29);L(a+38,k);H(a+42,0x0600,0x0e00,0xb001,0xbc30,0xbc02,0x4708);
        H(k,0xb500,0x8e88,0x3801,0x8688,0x0400,0x2800,0xd001,0x2000,0xe008,
            0x2002,0x8648,0x1c0a,0x322c,0x7810,0x2140,0x4308,0x7010,0x2001,0xbc02,0x4708);
        H(init,0xb570,0x4646,0xb440,0x4680,0x1c0e,0x1c11,0x1c1c,0x9d05,0x0609,0x0e09,0x0624,0x0e24,0x042d,0x0c2d);
        L(init+28,0x10d2);H(init+32,0x4640,0x1c31,0x1c22);L(init+38,0x10d4);
        H(init+42,0x1c32,0x322c,0x7811,0x2041,0x4240,0x4008,0x7010,0x2001,0x8670,0x86b5,0xbc08,0x4698,0xbc70,0xbc01,0x4700);
        V(0xc00,11,11,5,5,5,11,5,5,5,5,5,11,5,5,5,11,5,5,5,19,254);
        V(0xc40,5,11,11,11,5,5,5,5,5,11,5,5,11,11,5,5,5,11,254);
        return {...f,owner:{child:{start:at(0xb40),wait:at(0xb4e),returnAt:at(0xb51),returnTarget:at(call)+1},priorMap,previous:request.previous}};
    };
    const f=source(),got=prove(f.r,f.owner,()=>false);
    assert.ok(got);
    assert.deepEqual(got.streams.map(x=>[x.object.id,x.movement.count,x.action.handlers.length]),[[23,20,3],[255,18,2]]);
    assert.deepEqual(got.records.map(x=>x.operands),[[23,f.at(0xc00)],[255,f.at(0xc40)],[0],[]]);
    assert.equal(got.streams[0].action.handlers.find(x=>x.kind==="counted-tail").direction,3);
    for(const change of [
        f=>f.V(0xb48,23),f=>f.V(0xb4f,23),f=>f.V(0xb51,3),f=>f.W(0xb4a,f.at(0xc00)),
        f=>f.V(0xc01,19),f=>f.V(0xc51,19),f=>f.H(0x101c,0x2204),f=>f.H(0x1044,0x3802),
        f=>f.H(0x1080+58,0x86f0),f=>f.W(0x764,f.at(0x5a0)+1),f=>f.V(0xc14,...Array(14).fill(5)),
        f=>f.owner.child.wait++,f=>f.owner.priorMap.object={...f.owner.priorMap.object,arena:0}
    ]){
        const a=source();change(a);assert.equal(prove(a.r,a.owner,()=>false),null,change.toString());rejects++;
    }
    for(const site of [f.at(0xb40),f.at(0xc40),f.at(0x760),f.at(0x64c)]){
        assert.equal(prove(f.r,f.owner,p=>p===site),null);rejects++;
    }

    const postSource=()=>{
        const f=source(),{at,H,W,V}=f,{child}=f.owner,op=z?27:23,
            flagCell=0x600+4*op,flagRow=0x780,entry=0x1100,done=0x1120;
        W(flagCell,at(flagRow));W(flagCell+4,at(flagRow+8));
        W(flagRow,at(entry)+1);W(flagRow+4,at(done)+1);W(flagRow+8,0);
        H(entry,0x7842,0x2320,0x431a,0x7042,0x2001,0x8648,0x4770);
        H(done,0x2001,0x4770);
        V(0xc00,5,op,254);V(0xc40,11,5,op,254);
        V(0xb3a,20,16,0,13,0,21);W(0x950,at(0x1140)+1);W(0x954,at(0x1160)+1);
        V(0xb51,0x80); // first untouched parent byte; not a RETURN
        const receipt={base:at(0x900),end:at(0x980),runner:at(0x100),offset:at(0xb3a),frontier:child.start,
            child:{start:child.start,wait:child.wait,continuation:at(0xb51),applies:[
                {address:child.start,actor:23,motion:at(0xc00)},{address:child.start+7,actor:255,motion:at(0xc40)}]},
            records:[{kind:"animated-door-open",offset:at(0xb3a),opcode:20,target:at(0x1140)+1,params:[2,2],operands:[16,13]},
                {kind:"animated-door-wait",offset:at(0xb3f),opcode:21,target:at(0x1160)+1,params:[],operands:[]}]};
        return {...f,op,flagCell,flagRow,entry,done,newOwner:{door:receipt,priorMap:f.owner.priorMap,previous:f.owner.previous}};
    };
    const doorFixture=postSource(),post=provePostDoor(doorFixture.r,doorFixture.newOwner,()=>false);
    assert.ok(post);
    assert.equal(post.frontier,doorFixture.at(0xb51));
    assert.equal(post.records.length,3);
    assert.deepEqual(post.records.map(x=>x.operands),[[23,doorFixture.at(0xc00)],[255,doorFixture.at(0xc40)],[0]]);
    for(const stream of post.streams){
        const flag=stream.action.handlers.at(-1);
        assert.equal(flag.action,doorFixture.op);
        assert.equal(flag.kind,"flag-tail");
        assert.deepEqual(flag.entries,[doorFixture.at(doorFixture.entry)+1,doorFixture.at(doorFixture.done)+1]);
    }
    const untouched=postSource();
    untouched.V(0xb51,0xff);
    assert.deepEqual(provePostDoor(untouched.r,untouched.newOwner,()=>false),post);
    for(const change of [
        f=>{delete f.newOwner.door;}, f=>f.newOwner.door.frontier++,f=>f.newOwner.door.child.continuation++,f=>f.newOwner.door.child.applies[1].motion++,
        f=>f.newOwner.door.base+=4, f=>f.newOwner.door.records[0].target+=2,
        f=>f.newOwner.door.records[1].kind="return",f=>f.V(0xb3b,17),f=>f.V(0xb3f,3),
        f=>f.V(0xc00,f.op,5,254),f=>f.V(0xc42,5),f=>f.V(0xc42,19),
        f=>f.W(f.flagCell+4,f.at(f.flagRow+12)),f=>f.H(f.entry+2,0x2310),
        f=>f.H(f.entry+10,0x8688),f=>f.H(f.done,0x2000),f=>f.W(f.flagRow+4,f.at(f.entry)+1),
        f=>f.V(0xc00,5,5,5,f.op,254)
    ]){
        const a=postSource();change(a);assert.equal(provePostDoor(a.r,a.newOwner,()=>false),null,change.toString());rejects++;
    }
    for(const protect of [doorFixture.entry,doorFixture.flagCell,doorFixture.flagRow,0xc40]){
        // Code remains independently available: the external data fence
        // is exercised on action slot, action row and movement data.
        if(protect===doorFixture.entry)continue;
        assert.equal(provePostDoor(doorFixture.r,doorFixture.newOwner,p=>p===doorFixture.at(protect)),null);rejects++;
    }
}
console.log("paired walk witness: two relocated actor/player streams, counted and post-door flag tails, "+rejects+" rejection controls");
