"use strict";
const assert=require("node:assert/strict");
const {discover}=require("../script-map-transition");
const R=0x08000000;
function build(shift){
    const rom=Buffer.alloc(0x3800),B=(a,v)=>rom.writeUInt8(v,a-R),H=(a,v)=>rom.writeUInt16LE(v,a-R),
        W=(a,v)=>rom.writeUInt32LE(v>>>0,a-R),words=(a,values)=>values.forEach((v,i)=>H(a+2*i,v)),
        at=p=>R+shift+p;
    const call=(a,d)=>{const o=d-a-4;H(a,0xf000|((o>>12)&2047));H(a+2,0xf800|((o>>1)&2047));};
    const lit=(a,r,p,data)=>{const d=(p-((a+4)&~3))/4;assert.ok(Number.isInteger(d)&&d>=0&&d<=255);
        H(a,0x4800|(r<<8)|d);W(p,data);};
    const op=0x22,base=at(0x2600),end=base+0x140,offset=at(0x2300),runner=at(0x300),half=at(0x480),
        a=at(0x500),v=at(0x600),ptr=at(0x640),setter=at(0x800),writer=at(0x880),
        transition=at(0x900),gate=at(0xa00),reset=at(0xa40),check=at(0xb00),core=at(0xb80),
        adapt=at(0xc00),getter=at(0xc80),table=at(0x2900),entries=at(0x2940),headerBegin=at(0x2a00),
        layout=at(0x2b00),root=0x02001200,mapGroup=1,mapNumber=1;
    words(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20]);
    call(runner+106,runner+120);H(runner+120,0x4708);
    words(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770]);
    words(a,[0xb570,0x464e,0x4645,0xb460,0xb081,0x1c05,0x68a8,0x7801,0x4689,0x3001,0x60a8,
        0x7801,0x4688,0x1c41,0x60a9,0x7846,0x3101,0x60a9,0x1c28]);
    [[38,half],[46,v],[58,half],[66,v],[106,setter],[110,transition],[114,reset]].forEach(([n,d])=>call(a+n,d));
    words(a+42,[0x0400,0x0c00]);words(a+50,[0x1c04,0x0424,0x0c24,0x1c28]);
    words(a+62,[0x0400,0x0c00]);words(a+70,[0x4649,0x0609,0x1609,0x4689,0x4641,0x0609,0x1609,
        0x4688,0x0636,0x1636,0x0624,0x1624,0x0600,0x1600,0x9000,0x4648,0x1c32,0x1c23]);
    words(a+118,[0x2001,0xb001,0xbc18,0x4698,0x46a1,0xbc70,0xbc02,0x4708]);
    words(v,[0xb510,0x0400,0x0c04,0x1c20]);call(v+8,ptr);
    words(v+12,[0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708]);
    words(ptr,[0xb570,0x0400,0x0c04,0x1c26]);lit(ptr+8,0,ptr+20,0x3fff);
    words(ptr+10,[0x4284,0xd804,0x2000]);H(ptr+16,0xe00e);words(ptr+48,[0xbc70,0xbc02,0x4708]);
    words(setter,[0xb570,0xb082,0x1c04,0x1c0d,0x1c16,0x9906]);lit(setter+12,0,setter+56,root);
    words(setter+14,[0x0624,0x1624,0x062d,0x162d,0x0636,0x1636,0x061b,0x161b,0x9300,0x0609,
        0x1609,0x9101,0x1c21,0x1c2a,0x1c33]);
    call(setter+44,writer);words(setter+48,[0xb002,0xbc70,0xbc01,0x4700]);
    words(writer,[0xb530,0x9c03,0x9d04,0x7001,0x7042,0x7083,0x0624,0x1624,0x8084,0x062d,0x162d,
        0x80c5,0xbc30,0xbc01,0x4700]);
    H(transition,0xb500);
    [[2,gate],[6,check],[10,at(0xd00)],[14,at(0xd04)],[20,at(0xd08)],[34,at(0xd0c)]]
        .forEach(([n,d])=>call(transition+n,d));
    H(transition+18,0x2009);H(transition+28,0x6001);H(transition+32,0x210a);
    words(transition+38,[0xbc01,0x4700]);
    lit(transition+24,0,transition+44,root+12);lit(transition+26,1,transition+48,at(0xd21));
    lit(transition+30,0,transition+52,at(0xd29));
    lit(gate,1,gate+8,root+28);words(gate+2,[0x2001,0x7008,0x4770]);
    lit(reset,0,reset+16,root+32);words(reset+2,[0x2200,0x2101,0x7041,0x7001,0x7082,0x4770]);
    H(check,0xb510);call(check+2,core);H(core,0xb500);lit(core+2,0,core+16,root);
    call(core+4,adapt);words(core+8,[0x0400,0x0c00,0xbc02,0x4708]);
    words(adapt,[0xb500,0x1c01,0x2000,0x5608,0x0400,0x0c00,0x7849,0x0609,0x1609,0x0409,0x0c09]);
    call(adapt+22,getter);words(adapt+26,[0x8a00,0xbc02,0x4708]);
    words(getter,[0x0400,0x0409]);lit(getter+4,2,getter+20,table);
    words(getter+6,[0x0b80,0x1880,0x6800,0x0b89,0x1809,0x6808,0x4770]);
    const events=at(0x2c00),fields=[layout,events,at(0x2d00),0,0x00050001,0,0],header=headerBegin+56;
    W(table,entries);W(table+4,entries+4);W(entries,headerBegin);W(entries+4,headerBegin+28);W(entries+8,header);
    fields.forEach((v,j)=>W(header+4*j,v));W(layout,8);W(layout+4,9);
    const worldPlans=[{base:table,groups:[0,1],offsets:[entries,entries+4],records:[fields,fields,fields],headerBegin,
        layouts:new Map([[layout,{width:8,height:9}]])}];
    let p=offset;
    const records=["var","bit-clear","var","bit-set","bit-set"].map((kind,i)=>{
        const k=p++,opcode=8+i,target=at(0xd61+4*i),params=i===0||i===2?[2,2]:[2],operands=params.map((n,j)=>{
            const v=0x1220+5*i+j;H(p,v);p+=n;return v;
        });
        B(k,opcode);W(base+4*opcode,target);
        return {offset:k,opcode,target,kind,params,operands};
    });
    const prior={base,end,runner,offset,frontier:p,records,half};
    B(p,op);B(p+1,mapGroup);B(p+2,mapNumber);B(p+3,255);H(p+4,4);H(p+6,8);W(base+4*op,a|1);
    // A byte following the warp is never nominated by this witness.
    B(p+8,0x27);
    return {rom,prior,worldPlans,a,header,layout,transition,root,getter,table,entries,call,ptr,H,W,B,p,op,callback:at(0xd21),task:at(0xd29)};
}
for(const shift of [0,0x360]){
    const e=build(shift),prove=()=>discover(e.rom,e),ok=prove();
    assert.ok(ok);
    assert.deepEqual(ok.destination,{group:1,number:1,selector:-1,x:4,y:8,index:2,header:e.header,layout:e.layout});
    assert.deepEqual(ok.readers,[{at:e.a+14,reg:1,src:0,plus:0},{at:e.a+22,reg:1,src:0,plus:0},
        {at:e.a+30,reg:6,src:0,plus:1}]);
    assert.equal(ok.frontier,e.p+8);
    assert.deepEqual(ok.records,[{offset:e.p,opcode:e.op,target:e.a|1,kind:"map-warp-explicit",params:[1,1,1,2,2],
        operands:[1,1,255,4,8]}]);
    assert.ok(ok.targets.includes(e.callback)&&ok.targets.includes(e.task));
    for(const change of [
        e=>e.prior.records[4].kind="var",e=>e.prior.records[2].operands[1]++,e=>e.prior.frontier++,
        e=>e.B(e.p+1,2),e=>e.B(e.p+2,3),e=>e.B(e.p+3,0),e=>e.H(e.p+4,0x4000),e=>e.H(e.p+6,9),
        e=>e.W(e.header+4,0),e=>e.W(e.entries+8,e.header-28),e=>e.worldPlans.push(e.worldPlans[0]),
        e=>e.worldPlans[0].base+=4,e=>e.W(e.layout+4,8),e=>e.H(e.a+30,0x7806),
        e=>e.H(e.a+118,0x2000),e=>e.H(e.ptr+14,0x2001),e=>e.W(e.transition+44,e.root)]){
        const f=build(shift);change(f);assert.equal(discover(f.rom,f),null);
    }
    e.B(e.p+8,0xff);assert.deepEqual(prove(),ok);
}
console.log("PASS relocated native explicit warp witness and 34 structural rejection controls; no tail grants");
