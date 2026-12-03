"use strict";

const assert = require("node:assert/strict");
const { verify } = require("./verify");
function example(base, n, budget, tag) {
  const id = x => tag + x;
  const a = base + n * 12;
  const l = (off, name) => ["load", a + off, 4, name];
  const s = (off, value) => ["store", a + off, 4, value];
  const row = (kind, reg) => [[0,4,"source"],[4,4,"destination"],
    [8,2,"units"],[10,1,"mode"]].map(x => [kind,base,12,reg,...x]);
  const build = (name, ops, next) => [id(name), { ops, next: next.map(id) }];
  return { base, capacity: n, stride: 12, budget, entry: id("start"),
    roles: Object.fromEntries(["init","dispatch","pushCheck","push","drainCheck","drain"]
      .map(x => [x, id(x)])),
    blocks: new Map([
      build("start", [["other-store", 0x02000000, 4]], ["init"]),
      build("init", [...Array(n * 3)].map((_,i) => ["store",base + 4*i,4,0])
        .concat([s(0,0),s(4,0),s(8,0),s(12,0),s(16,budget)]), ["dispatch"]),
      build("dispatch", [], ["pushCheck","drainCheck"]),
      build("pushCheck", [l(8,"count"),l(12,"used"),l(16,"limit"),
        ["guard-enqueue",n,"count","used","limit","cost"]], ["push","dispatch"]),
      build("push", [l(4,"tail"),...row("store-indexed","tail"),
        s(4,["wrap-inc","tail",n-1]),s(8,["inc","count"]),s(12,["add","used","cost"])], ["dispatch"]),
      build("drainCheck", [l(8,"count"),["guard-nonempty","count"]], ["drain","dispatch"]),
      build("drain", [l(0,"head"),...row("load-indexed","head"),
        ["dma3-transfer","source","destination","units","mode","bounded-disjoint-queue"],
        s(0,["wrap-inc","head",n-1]),s(8,["dec","count"]),s(12,["subtract-checked-cost","used"])], ["dispatch"])
    ]) };
}
for (const [base,n,budget] of [[0x02000100,16,4096],[0x02026340,8,512],[0x0203ffa0,4,1536]]) {
  const tag = base.toString(16);
  const got = verify(example(base,n,budget,tag));
  assert.equal(got.ok,true);
  assert.equal(got.schema.bytes,n*12+20);
  const ram = new Uint8Array(got.schema.bytes + 2).fill(0xaa);
  const view = new DataView(ram.buffer);
  for (const {address,width,value} of got.schema.initialWords) {
    assert.equal(width, 4);
    view.setUint32(address-base+1,value,true);
  }
  assert.equal(ram[0],0xaa);
  assert.equal(ram.at(-1),0xaa);
  assert.ok(ram.subarray(1,-5).every(x => x === 0));
  assert.equal(view.getUint32(ram.length-5,true),budget);
}
function bad(pattern, mutate) {
  const g = example(0x02000100,16,4096,"x");
  const b = role => g.blocks.get("x"+role);
  mutate(g,b);
  const got = verify(g);
  assert.equal(got.ok,false);
  assert.match(got.reason,pattern);
}
bad(/stride/, g => g.stride = 16);
bad(/role/, (g,b) => b("push").ops[1][2] = 16);
bad(/role/, (g,b) => b("drain").ops[4][5] = 2);
bad(/alias/, (g,b) => b("start").ops[0][1] = g.base + 8);
bad(/alias/, (g,b) => b("start").ops[0][1] = g.base + 0x40000);
bad(/alias/, (g,b) => b("start").ops[0] = ["unknown-store"]);
bad(/capacity/, g => g.capacity = 17);
bad(/capacity/, g => g.capacity = 128);
bad(/budget/, g => g.budget = 0x80000000);
bad(/queue range/, g => g.base = 0x0203fff0);
bad(/role/, (g,b) => b("pushCheck").ops[3][1] = 17);
bad(/role/, (g,b) => b("push").ops[6][3] = ["inc","tail"]);
bad(/role/, (g,b) => b("drainCheck").ops[0][1] -= 4);
bad(/role/, (g,b) => b("init").ops[0][3] = 1);
bad(/edges/, (g,b) => b("pushCheck").next.reverse());
bad(/dominant/, (g,b) => b("start").next.push(g.roles.pushCheck));
bad(/dominant/, (g,b) => b("start").next.push(g.roles.drain));
bad(/role/, (g,b) => b("drain").ops[5].pop());
console.log("PASS 3 relocated typed initializers + producer/drain shapes, 18 negative proofs");
