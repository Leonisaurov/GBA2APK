"use strict";
const { check } = require("./proof");
const assert = require("node:assert/strict");
const BASE = 0x08000000;
function fixture(start, queue, n) {
  const rom = Buffer.alloc(2048);
  const lit = (start + 0x163) & ~3;
  const p = start, d = start + 0x60;
  const meta = queue+12*n;
  const put32=(o,v)=>rom.writeUInt32LE(v,o);
  put32(lit,queue);put32(lit+4,meta);put32(lit+8,0x040000d4);
  function make(at,push) {
    let pc = at;
    const w=i=>{rom.writeUInt16LE(i,pc);pc+=2;};
    const land=(r,off)=>w(0x4800|r<<8|(lit+off-((pc+4)&~3))/4);
    land(0,0);land(1,4);w(0x688a);w(push?0x2a00+n:0x2a00);
    const guard=pc;w(0);
    w(push?0x684b:0x680b);w(0x2700+n-1);w(0x403b);
    w(0x005f);w(0x18ff);w(0x00bf);w(0x183f);
    if(push) {w(0x603c);w(0x607d);w(0x60be);}
    else {w(0x683c);w(0x687d);w(0x68be);land(7,8);w(0x603c);w(0x607d);w(0x60be);}
    w(0x3301);w(0x2700+n-1);w(0x403b);w(push?0x604b:0x600b);
    w(push?0x3201:0x3a01);w(0x608a);
    rom.writeUInt16LE((push?0xd200:0xd000)|((pc-guard-4)/2),guard);w(0x4770);
  }
  make(p,true);make(d,false);
  return {rom,p,d,lit};
}
for (const [start,queue,n] of [[0xc0,0x02000000,16],[0x222,0x0202bf20,8]]) {
  const w=fixture(start,queue,n);
  const r=check(w.rom,BASE+w.p,BASE+w.d);
  assert.equal(r.ok,true,JSON.stringify(r));
  assert.equal(r.producer.capacity,n);
  assert.equal(r.consumer.base,queue);
}
function bad(expected, mutate) {
  const w=fixture(0xc0,0x02000100,16); mutate(w);
  const r=check(w.rom,BASE+w.p,BASE+w.d);
  assert.equal(r.ok,false); assert.match(r.reason,expected);
}
bad(/stride/,({rom,d})=>rom.writeUInt16LE(0x00ff,d+20)); // x24
bad(/cursor mask/,({rom,p})=>rom.writeUInt16LE(0x271f,p+12));
bad(/DMA3 MMIO/,({rom,lit})=>rom.writeUInt32LE(0x040000c8,lit+8));
bad(/count guard/,({rom,d})=>rom[d+9]=0xd1); // inverted BEQ->BNE
bad(/branch target/,({rom,p})=>rom[p+8]--); // before return
console.log("PASS real Thumb bytes: 2 relocated paired roles; 5 negative candidates; no authority granted");
