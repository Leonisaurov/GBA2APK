"use strict";
const assert=require("node:assert/strict"),{prove,prepare,nominate}=require("../script-trainer-encounter");
for(const z of [0,0x300]){
    const R=0x08000000,A=p=>R+z+p,r=Buffer.alloc(0x3000),o=0x02000100+z,
          a=0x220,e=0x2a0,m=0x3a0,f=0x3c0,pause=0x3e0,transition=0x420,cb=0x440,base=0x500,child=0x900,
          site=child+27,opcode=41;
    const h=(p,...xs)=>xs.forEach((v,i)=>r.writeUInt16LE(v,p+z+2*i)),
          w=(p,v)=>r.writeUInt32LE(v>>>0,p+z),
          b=(p,v)=>r.writeUInt8(v,p+z),
          lit=(p,i,q,v)=>{h(p,0x4800|i<<8|(q-((p+4)&~3))>>2);w(q,v);},
          bl=(p,q)=>{const d=(q-p-4)>>1;h(p,0xf000|(d>>11&2047),0xf800|(d&2047));};
    h(a,0xb500);bl(a+2,e);h(a+6,0x2001,0xbc02,0x4708);
    h(e,0xb510);lit(e+2,4,e+64,o+4);h(e+4,0x2008,0x6020);bl(e+8,m);
    h(e+12,0x0600,0x0e00,0x2809,0xd109);bl(e+20,f);
    h(e+24,0x2103,0x4001,0x2900,0xd003,0x6820,0x2110,0x4308,0x6020);
    lit(e+40,1,e+68,o+32);lit(e+42,0,e+72,A(cb)+1);h(e+44,0x6088);
    bl(e+46,transition);bl(e+50,pause);h(e+54,0xbc10,0xbc01,0x4700);
    lit(m,0,m+8,o);h(m+2,0x7800,0x4770);
    lit(f,0,f+8,o+2);h(f+2,0x8800,0x4770);
    lit(pause,1,pause+8,o+64);h(pause+2,0x2001,0x7008,0x4770);h(cb,0x4770);h(transition,0x4770);
    const mode={child:A(child),modeRAM:o,flags:o+2},engine={base:A(base),end:A(base+512)};
    h(site-13,0x187);h(site-10,0x800d,2);b(site-5,1);w(site-4,A(site+0x30));b(site,opcode);w(base+4*opcode,A(a)+1);
    const native=prove(r,{tag:A(a)+1,mode:o,flags:o+2});
    assert.deepEqual(native.targets,[A(a)+1,A(e)+1,A(cb)+1,A(transition)+1]);
    assert.deepEqual(nominate(r,{engine,mode}),native.targets);
    const quest={kind:"trainer-child-quest-state",motion:{parser:{...engine,...mode,kind:"trainer-battle-parser-mode9",
        descRows:[{},{},{dst:o+2}]}},offset:A(child+13),frontier:A(site),
        taken:A(site+0x30),records:[{offset:A(child+13)},{},{offset:A(site-6),operands:[1,A(site+0x30)]}]};
    const q=prepare(r,{quest});
    assert.equal(q.offset,A(site));assert.equal(q.frontier,A(site+1));
    assert.deepEqual(q.records[0].operands,[]);
    assert.equal(prepare(r,{quest},p=>p===A(site)),null);
    assert.equal(prepare(r,{quest:{...quest,taken:A(site)}}),null);
    b(site+1,255);assert.deepEqual(prepare(r,{quest}),q);
    w(site-4,A(site));assert.equal(prepare(r,{quest}),null);assert.deepEqual(nominate(r,{engine,mode}),[]);
    w(site-4,A(site+0x30));
    for(const [at,value] of [[a+6,0x2000],[e+24,0x2102],[e+44,0x6048],[m+2,0x8800],[f+2,0x7800],[pause+2,0x2000]]){
        const bad=Buffer.from(r);bad.writeUInt16LE(value,z+at);assert.equal(prepare(bad,{quest}),null);
    }
}
console.log("native trainer launch: two relocated zero-operand commands, no successor grant, and ABI denials");
