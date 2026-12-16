"use strict";
const assert=require("node:assert/strict"),{prove}=require("../thumb-list-widget-publication");
const GBA=0x08000000;
for(const [s,a,link,table] of [[0x224,0x420,0x610,0x830],[0x376,0x540,0x802,0xa40],[0x4a0,0x640,0x850,0xb00]]){
    const rom=Buffer.alloc(0x1800);
    const seq=(p,...ops)=>ops.forEach((v,i)=>rom.writeUInt16LE(v,p+i*2));
    const w=(p,v)=>rom.writeUInt32LE(v,p);
    const pool=((s+10)&~3)+128,leaf=table+0x100,type=table+0x70;
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(s-12,0xb5f8,0x2600,0x0004,0x6086,0x6040,0x6000,0x2008);
    bl(s+2,a);seq(s+6,0x4f20,0x003b,0x3334,0x6046,0x6003,0x0005,0x200c);
    bl(s+20,a);seq(s+24,0x0021,0x6085);bl(s+28,link);
    seq(s+32,0x68a3,0x3301,0x60a3);
    w(pool,GBA+table-0x34);w(table-4,GBA+type);w(type+4,GBA+type+0x20);
    for(let i=0;i<9;i++){w(table+4*i,GBA+leaf+4*i+1);seq(leaf+4*i,0x2000|(i===6?1:0),0x4770);}
    seq(a,0xb510,0x1e04,0xd100,0x3401,0x0020);bl(a+10,a+0x80);
    seq(a+14,0x2800,0xd002,0xbc10,0xbc02,0x4708);
    seq(link,0x684b,0x6001,0x6043,0x6018,0x6048,0x4770);
    const result={addressPoint:GBA+table,slot24:GBA+leaf+25,nodePayloadOffset:8};
    assert.deepEqual(prove(rom,s),result);
    for(const [p,v] of [[s,0x200c],[s-10,0x2601],[s+6,0x4e20],[s+12,0x6045],[s+14,0x6007],
        [s+16,0x0006],[s+18,0x2008],[s+24,0x0020],[s+26,0x6045],[s+30,0xf800],
        [s+34,0x3302],[a+20,0xbc04],[link+8,0x6088],[table-8,1],[table+24,0],[leaf+24,0x2000]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(v,p);
        assert.equal(prove(bad,s),null,`mutation 0x${p.toString(16)}`);
    }
}
console.log("PASS widget publication: 3 relocated producers and 48 rejected mutations; no consumer lowering");
