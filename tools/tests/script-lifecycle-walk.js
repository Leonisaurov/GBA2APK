"use strict";
const assert=require("node:assert/strict"),{prove}=require("../script-map-movement-proof"),B=0x08000000;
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
    return {r,at,H,W,V,request,count,period};
}
const {discover}=require("../script-lifecycle-walk");
for(const [z,short,id] of [[0,true,17],[0x300,false,30]]){
    const {r,at,H,W,V,request}=fixture(z,short),priorMap=prove(r,request,()=>false);
    assert(priorMap);
    const {base,end,runner,previous}=request,root=at(0x1100),offset=root+3,source=at(0x1180),
        hStart=at(0x1200),header=hStart+28,layout=at(0x1300),events=at(0x1360),
        objects=at(0x1400),objectRow=objects+24,descriptor=at(0x1600),pred=at(0x1640),state=at(0x1700),lock=at(0x1780),
        group=1,number=0,variable=0x4000+id,value=2,turn=priorMap.action.handlers.at(-1);
    const b=(p,v)=>r.writeUInt8(v,p-B),w=(p,v)=>r.writeUInt32LE(v,p-B),h=(p,v)=>r.writeUInt16LE(v,p-B);
    w(base+4*16,lock|1);w(base+4*17,state|1);b(root,16);b(root+1,17);b(root+2,0);
    b(offset,3);h(offset+1,id);w(offset+3,source);b(offset+7,10);h(offset+8,0);
    for(let j=0;j<4;j++)b(source+j,turn.action);b(source+4,0xfe);
    w(header,layout);w(header+4,events);w(header+8,descriptor);b(events,2);w(events+4,objects);b(objects,id+1);b(objectRow,id);
    b(descriptor,2);w(descriptor+1,pred);h(pred,variable);h(pred+2,value);w(pred+4,root);
    const world={headerBegin:hStart,groups:[0,1],records:[[0],[layout,events,descriptor]],
        events:new Map([[events,{counts:[2,0,0,0],pointers:[objects,0,0,0]}]]),objectRows:new Map([[objectRow,{localId:id}]]),
        triggers:new Map([[descriptor,{tag:2,target:pred}]]),predicates:new Map([[pred,{lhs:variable,rhs:value,target:root}]])};
    const common={base,end,runner},warp={...common,destination:{group,number,index:1,header,layout}},entry={...common,
        offset:root,frontier:offset,owner:{kind:2,header,trigger:descriptor,predicate:pred,list:pred,variable,value,root},
        records:[{offset:root,opcode:16,target:lock|1,kind:"lock"},
            {offset:root+1,opcode:17,target:state|1,kind:"save-replace-lifecycle-state",operands:[0]}]};
    const opts={entry,warp,previous:{...previous,movement:{start:at(0x1900),end:at(0x1902)},wait:{...previous.wait,continuation:at(0x1750)|1}},priorMap,worldPlans:[world]};
    r.readUInt8=function(q){assert(![offset+10,source+5].includes(q+B),"unowned command/array suffix");
        return Buffer.prototype.readUInt8.call(this,q);};
    const x=discover(r,opts,()=>false);
    assert(x);assert.equal(x.frontier,offset+10);
    assert.deepEqual(x.records.map(y=>y.operands),[[id,source],[0]]);
    assert.deepEqual(x.proof.movement.bytes,[turn.action,turn.action,turn.action,turn.action,0xfe]);
    assert.equal(x.proof.object.id,id);assert.equal(x.proof.object.mapNumber,number);assert.equal(x.proof.object.mapGroup,group);
    assert.equal(x.proof.action.handlers[0],turn);assert.equal(x.proof.owner.objectRow,objectRow);
    for(const [at,v,n=1] of [[root,0],[root+2,1],[offset,1],[offset+1,255,2],[offset+3,turn.row,4],
        [offset+7,17],[offset+8,id,2],[source+1,99],[source+4,1],[objects,id],[objectRow,id+1],
        [events+4,objects+24,4],[header+4,events+32,4],[pred+2,value+1,2],[pred+4,root+1,4],
        [turn.cell,turn.row+4,4],[turn.row,1,4],[turn.entries[0]-1+6,0,2]]){
        const bad=Buffer.from(r);bad.writeUIntLE(v,at-B,n);assert.equal(discover(bad,opts,()=>false),null);
    }
    assert.equal(discover(r,opts,p=>p===source),null);assert.equal(discover(r,opts,p=>p===offset),null);
    assert.equal(discover(r,{...opts,worldPlans:[world,world]},()=>false),null);
}
console.log("PASS lifecycle movement reuses exact native phases: two layouts, 42 negatives, no suffix grant");
