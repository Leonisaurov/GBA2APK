"use strict";

// Exact bounded Thumb idiom; private experiment, never installs a lowering.
const { translateThumb } = require("../../tools/arm");
const ROM = 0x08000000;
const load = (r,b,o) => 0x6800 | (o/4)<<6 | b<<3 | r;
const store = (r,b,o) => load(r,b,o) ^ 0x0800;
const add = (d,s,r) => 0x1800 | r<<6 | s<<3 | d;
const shl = (d,s,n) => n<<6 | s<<3 | d;
const cmp = (r,n) => 0x2800 | r<<8 | n;
function check(rom, producer, consumer) {
  const deny = reason => ({ ok:false, reason });
  if (![producer,consumer].every(p => Number.isInteger(p) && p >= ROM &&
    p < ROM+rom.length && p%2===0)) return deny("code root");
  const literals = new Set(), sites = new Set();
  return (() => {
    try {
      function role(pc, push) {
        const take = () => {
          const at = pc; pc += 2;
          if (sites.has(at)) throw Error("overlapping code");
          sites.add(at);
          const h = rom.readUInt16LE(at-ROM);
          if (!translateThumb(h,at,rom.length >= at-ROM+4 ? rom.readUInt16LE(at-ROM+2) : null))
            throw Error("decoder refused");
          return [h,at];
        };
        const exact = (want, why) => { if(take()[0]!==want) throw Error(why); };
        function literal(reg) {
          const [h,at]=take();
          if ((h&0xff00)!==(0x4800|reg<<8)) throw Error("literal instruction");
          const a=((at+4)&~3)+(h&255)*4;
          literals.add(a); literals.add(a+2);
          return rom.readUInt32LE(a-ROM);
        }
        const base = literal(0), meta = literal(1);
        const size = meta-base, cap=size/12;
        if (base<0x02000000 || base%4 || meta+20>0x02040000 ||
            !Number.isInteger(cap) || cap<2 || cap>64 || cap&(cap-1))
          throw Error("canonical range or capacity");
        exact(load(2,1,8),"count read");
        exact(cmp(2,push?cap:0),"count check");
        const [branch,bpc]=take();
        const cc = push ? 2 : 0; // BCS (unsigned >= capacity) / BEQ (zero).
        if ((branch>>>8)!==(0xd0|cc)) throw Error("count guard");
        const exit=bpc+4+((branch<<24)>>23);
        exact(load(3,1,push?4:0),"cursor read");
        exact(0x2700|(cap-1),"cursor mask constant");
        exact(0x403b,"cursor mask before indexing"); // AND r3,r7
        exact(shl(7,3,1),"stride x2");
        exact(add(7,7,3),"stride x3");
        exact(shl(7,7,2),"stride x12");
        exact(add(7,7,0),"indexed base");
        if(push) {
          exact(store(4,7,0),"record source");
          exact(store(5,7,4),"record destination");
          exact(store(6,7,8),"record control");
        } else {
          exact(load(4,7,0),"record source");
          exact(load(5,7,4),"record destination");
          exact(load(6,7,8),"record control");
          if(literal(7)!==0x040000d4) throw Error("DMA3 MMIO base");
          exact(store(4,7,0),"DMA3 SAD");
          exact(store(5,7,4),"DMA3 DAD");
          exact(store(6,7,8),"DMA3 CNT");
        }
        exact(0x3301,"cursor increment");
        exact(0x2700|(cap-1),"wrap constant");
        exact(0x403b,"cursor wrap");
        exact(store(3,1,push?4:0),"cursor publish");
        exact(push?0x3201:0x3a01,"count inc/dec");
        exact(store(2,1,8),"count publish");
        if (pc!==exit) throw Error("alternate branch target");
        exact(0x4770,"role return"); // BX LR
        return {base,meta,capacity:cap,exit};
      }
      const p=role(producer,true), d=role(consumer,false);
      if (p.base!==d.base || p.meta!==d.meta) return deny("producer/consumer alias mismatch");
      if ([...sites].some(a=>literals.has(a))) return deny("literal overlaps code");
      return {ok:true, producer:p, consumer:d, evidence:"decoded body-only; no proof grant"};
    } catch(e) { return deny(e.message); }
  })();
}
module.exports = { check };
