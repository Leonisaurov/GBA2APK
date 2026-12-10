"use strict";
const t=require("node:assert/strict"),{prepare,source}=require("../trainer-transition-effect");
for(const z of [0,0x400]){
    const R=0x08000000,A=p=>R+p+z,rom=Buffer.alloc(0x2600),f2=0x300,f3=0x380,
        bank=0x800,selected=[0,1,3,4,6,9,11,12],
        h=(p,...xs)=>xs.forEach((v,i)=>rom.writeUInt16LE(v,z+p+2*i)),
        w=(p,v)=>rom.writeUInt32LE(v,z+p),
        lit=(p,r,at,value)=>{h(p,0x4800|r<<8|(at-((p+4)&~3))>>2);w(at,value);};
    h(f2,0xb510,0x1c04);lit(f2+4,1,f2+48,A(bank));
    h(f2+6,0x220a,0x5ea0,0x0080,0x1840,0x6800,0x2100);
    h(f2+22,0x8920,0x3001,0x8120,0x2000,0xbc10,0xbc02,0x4708);
    h(f3,0xb510,0x1c04,0x2000,0x84e0);lit(f3+8,1,f3+52,A(bank));
    h(f3+10,0x220a,0x5ea0,0x0080,0x1840,0x6800);
    h(f3+24,0x0600,0x0e00,0x28ff,0xd101,0x2001,0x84e0,0x2000,0xbc10,0xbc02,0x4708);
    for(const k of selected){const tip=0xb00+16*k;w(bank+4*k,A(tip)|1);h(tip,0xb530,0x0600,0x0e00);}
    const phase={kind:"trainer-transition-phase-destinations",table:A(bank+18*4),
        targets:[A(0x280)+1,A(0x2c0)+1,A(f2)+1,A(f3)+1],site:A(0x250),
        arena:0x03002100+z,main:0x03003000+z,screen:A(0x600)|1,parent:A(0x610)|1,child:A(0x620)|1,
        caller:A(0x630)|1,lut:{values:selected}};
    const q=prepare(rom,phase);
    t.deepEqual(q.rows.map(r=>r.type),selected);
    t.deepEqual(q.sites,[A(f2+14),A(f3+18)]);t.equal(q.link,A(0x259));
    t.equal(prepare(rom,phase,(p,n)=>p===A(bank+4*11)&&n===4),null);
    t.equal(prepare(rom,{...phase,table:A(bank+17*4)}),null);
    t.equal(prepare(rom,{...phase,lut:{values:[0,1,3,4,6,9,11,18]}}),null);
    const broken=Buffer.from(rom);
    broken.writeUInt32LE(A(0xb00+16*11),z+bank+4*11);
    t.ok(!prepare(broken,phase).rows.some(x=>x.type===11));
    const java=source(q,"held(g)");
    t.match(java,/site==.*state==2.*site==.*state==3/);
    t.match(java,/g.copyStackWord\(16\)/);
    t.match(java,/entry==.*g.readProvedCartWord/);
}
console.log("native transition effect: two relocated callback banks; gated by phase, original role and typed value");
