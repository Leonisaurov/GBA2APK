"use strict";
const assert=require("node:assert/strict"),{prepare}=require("../script-records"),ROM=0x08000000;
for(const [id,f,opcode,close,count] of [[0,0x234,18,31,39],[1,0x282,34,3,45]]){
    const rom=Buffer.alloc(0x1800),h=(a,v)=>rom.writeUInt16LE(v,a),w=(a,v)=>rom.writeUInt32LE(v>>>0,a);
    const seq=(a,v)=>v.forEach((x,i)=>h(a+2*i,x)),
        lit=(p,r,q,v)=>{h(p,0x4800|r<<8|(q-((p+4)&~3))/4);w(q,v);},
        bl=(p,q)=>{const d=q-p-4;seq(p,[0xf000|(d>>12&2047),0xf800|(d>>1&2047)]);};
    const pool=(f+64)&~3,arena=0x02000310+id*40,table=0xd80+id*0x180,
        init=f+120,start=f+172,run=f+212,read=f+360,handler=f+412,bit=f+484,
        end=f+574,stop=f+600,veneer=f+616,caller=f+650,cPool=(caller+16)&~3,stream=0x1103+id*0x54;
    seq(f,[0xb530,0x1c05]);lit(f+4,4,pool,arena);lit(f+6,1,pool+4,ROM+table);
    lit(f+8,2,pool+8,ROM+table+count*4);h(f+10,0x1c20);bl(f+12,init);
    seq(f+16,[0x1c20,0x1c29]);bl(f+20,start);lit(f+24,0,pool+12,arena);bl(f+26,run);
    seq(f+30,[0x0600,0x0e00,0x2801,0xd0f8,0xbc30,0xbc01,0x4700]);
    seq(init,[0xb500,0x1c03,0x2000,0x7058,0x6098,0x7018,0x6058,0x65d9,0x661a]);
    seq(start,[0x6081,0x2101,0x7041,0x2001,0x4770]);
    seq(run,[0xb510,0x1c04,0x7860,0x2801,0xd019]);
    seq(run+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20]);
    bl(run+106,veneer);h(veneer,0x4708);
    seq(read,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770]);
    h(handler,0xb500);bl(handler+2,read);seq(handler+6,[0x0400,0x0c00]);bl(handler+10,bit);
    seq(handler+14,[0x2000,0xbc02,0x4708]);w(table+4*opcode,ROM+handler+1);
    seq(bit,[0xb510,0x0400,0x0c04,0x1c20]);bl(bit+8,bit+64);h(bit+64,0x4770);
    seq(bit+12,[0x1c02,0x2a00,0xd006,0x2007,0x4020,0x2101,0x4081,0x7810,0x4301,
      0x7011,0x2000,0xbc10,0xbc02,0x4708]);
    h(end,0xb500);bl(end+2,stop);seq(end+6,[0x2000,0xbc02,0x4708]);seq(stop,[0x2100,0x7041,0x6081,0x4770]);
    w(table+4*close,ROM+end+1);
    lit(caller,0,cPool,ROM+stream);bl(caller+2,f);
    rom.set([opcode,22+id,1,opcode,36-id,2,close,0xd0],stream);
    const v=prepare(rom);
    assert.equal(v.plans[0].streams.get(ROM+stream).length,3);
    assert.deepEqual([...v.targets],[ROM+handler+1,ROM+end+1]);
    assert.equal(v.plans[0].bytes.has(ROM+stream+7),false);
    for(const mutate of [x=>x.writeUInt16LE(0x4770,veneer),
        x=>x.writeUInt16LE(0x7800,read+10),x=>x.writeUInt8(255,stream+6),
        x=>x.writeUInt32LE(ROM+end,table+4*close),x=>x.writeUInt32LE(ROM+stream+1,cPool)]){
        const bad=Buffer.from(rom);mutate(bad);assert.equal(prepare(bad).plans.length,0);
    }
}
console.log("PASS independently typed script records and retained operand/dispatch semantics");
