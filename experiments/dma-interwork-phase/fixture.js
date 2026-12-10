"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict");
const {proveArmStartupBanks}=require("../../tools/crt-resource-audit");
const rom=Buffer.alloc(0x800),w=(p,v)=>rom.writeUInt32LE(v>>>0,p),h=(p,v)=>rom.writeUInt16LE(v,p);
const base=0x08000000,dst=0x03001400,donor=0x620;
w(0,0xea00007e);rom[0xb2]=0x96;
[0x040000d4,base+donor,dst,0x84000004,dst|1].forEach((x,i)=>w(0x240+4*i,x));
for(let i=0;i<4;i++)w(0x200+4*i,0xe59f0038|(4+i)<<12);
w(0x210,0xe88400e0);w(0x214,0xe59fc034);w(0x218,0xe1a0e00f);w(0x21c,0xe12fff1c);
w(0x220,0xe3a07063);w(0x224,0xeafffffe);
h(donor,0x4800);h(donor+2,0x4700);w(donor+4,dst+8); // Thumb LDR r0,[PC]; BX r0; live literal.
w(donor+8,0xe3a06039);w(donor+12,0xe12fff1e); // ARM marker; BX lr.
const prove=x=>proveArmStartupBanks(x).filter(p=>p.dma);
const [plan]=prove(rom);
assert.ok(plan);
assert.deepEqual(plan.entryPoints,[dst|1]);
assert.deepEqual(plan.instructions.map(x=>[x.offset,x.thumb]),[[0,true],[2,true],[8,false],[12,false]]);
const bad=Buffer.from(rom);bad.writeUInt32LE(dst+0x8008,donor+4);
assert.equal(prove(bad).length,0,"mirror is not an authorized target");
fs.writeFileSync(process.argv[2],rom);
