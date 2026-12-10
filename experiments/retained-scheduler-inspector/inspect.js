'use strict';
// Closed, synthetic-experiment subset, diagnostic only. No guessed targets.
const fs = require('node:fs');
const signed = (n,b) => (n << (32-b)) >> (32-b);
const base = 0x08000000;
function inspect(rom) {
  const read = (pc,n) => {
    const i = pc-base;
    if (i < 0 || i+n > rom.length || pc%n) throw Error('outside aligned ROM');
    return n===4 ? rom.readUInt32LE(i) : rom.readUInt16LE(i);
  };
  const ram = a => Number.isInteger(a) && a%4===0 &&
    (a>>>24===2 ? 0x02000000+(a&0x3ffff) : a>>>24===3 ? 0x03000000+(a&0x7fff) : null);
  const lowRegisters = mask => Array.from({length:8},(_,i)=>i).filter(i=>mask&(1<<i));
  const knownRamBase = a => Number.isSafeInteger(a) && a>=0 && a<=0xffffffff && ram(a);
  const recordRamBeats = (s, pc, from, regs, updatedBase, b, label, kind) => {
    const canonical=ram(from), end=from+4*regs.length;
    // Require continuity including the exclusive end; a mirror rollover
    // must not normalize into an unrelated physical range.
    if (!knownRamBase(from) || !knownRamBase(end) ||
        ram(end)!==canonical+4*regs.length) throw Error(label+' bank/alias boundary');
    if (regs.some(i=>!Number.isInteger(get(s,i)))) throw Error(label+' unproved source value');
    const start=s.stores.length;
    for (const [beat,i] of regs.entries()) {
      store({...s,pc},from+4*beat,s.r[i]);
      Object.assign(s.stores[start+beat],{kind,register:i,beat,writeback:updatedBase});
    }
    s.r[b]=val(updatedBase);
  };
  const multiStore = (s, pc, a) => {
    const b=a>>>8&7, mask=a&255, from=get(s,b);
    if (!mask) throw Error('STMIA empty list');
    if (mask & (1<<b)) throw Error('STMIA base in list');
    if (!knownRamBase(from)) throw Error('STMIA unproved base');
    const regs=lowRegisters(mask);
    recordRamBeats(s,pc,from,regs,from+4*regs.length,b,'STMIA','thumb-stmia');
  };
  const push = (s, pc, a) => {
    const regs=lowRegisters(a&255);
    if (a&0x100) regs.push(14);
    if (!regs.length) throw Error('PUSH empty list');
    const sp=get(s,13);
    if (!knownRamBase(sp)) throw Error('PUSH unproved SP');
    const low=sp-4*regs.length;
    recordRamBeats(s,pc,low,regs,low,13,'PUSH','thumb-push');
  };
  const val = (n, chain=[]) => ({n,chain});
  const evidence = [];
  const queue = [{pc:base, thumb:false, r:Array(16).fill(null), m:{}, stores:[],visited:[],irqMasked:false}];
  let steps = 0;
  const get = (s,i) => s.r[i]?.n;
  const fail = (s,why) => evidence.push({pc:s.pc, why});
  const store = (s,a,v) => {
    const k=ram(a);
    if (!k) throw Error('unresolved or non-RAM write');
    s.stores.push({pc:s.pc,raw:a,canonical:k,value:v?.n??null});
    s.m[k]=v??null;
  };
  const load = (s,a,ownerBase) => {
    const k=ram(a);
    if (!k) throw Error('unresolved or non-RAM read');
    return val(s.m[k]?.n,[{pc:s.pc, canonical:k, base:ram(ownerBase)}]);
  };
  while (queue.length) {
    const s=queue.pop();
    const key=(s.thumb ? 1 : 0)+":"+s.pc;
    if (s.visited.includes(key)) { fail(s,"cycle before scheduler"); continue; }
    s.visited=[...s.visited,key];
    if (++steps>256) {fail(s,'bound exhausted');break;}
    const pc=s.pc;
    try {
      const a=read(pc,s.thumb?2:4);
      s.pc+=s.thumb?2:4;
      if (!s.thumb) {
        if (a>>>24===0xea) s.pc=pc+8+4*signed(a&0xffffff,24);
        else if (a===0xe321f0df) s.irqMasked=true; // exact fixture setup: IRQs masked
        else if (a>>>16===0xe59f && (a>>>12&15)!==15) s.r[a>>>12&15]=val(read(pc+8+(a&0xfff),4));
        else if (a>>>20===0xe58) store({...s,pc},get(s,a>>>16&15)+(a&0xfff),s.r[a>>>12&15]);
        else if (a>>>20===0xe3a && !(a&0xf00) && (a>>>12&15)!==15) s.r[a>>>12&15]=val(a&255);
        else if (a>>>4===0x0e12fff1) {
          const target=get(s,a&15);
          if (!(target&1)) throw Error('not a proved Thumb entry');
          s.pc=target-1; s.thumb=true; s.thumbEntry=s.pc;
        } else throw Error('unsupported ARM');
      } else if (a>>>11===9) s.r[a>>>8&7]=val(read(((pc+4)&~3)+4*(a&255),4));
      else if (a>>>12===6) {
        const d=a&7, b=a>>>3&7, addr=get(s,b)+4*(a>>>6&31);
        if (a&0x800) {
          const oldChain=s.r[b]?.chain??[];
          s.r[d]=load({...s,pc},addr,get(s,b));
          s.r[d].chain=[...oldChain,...s.r[d].chain];
        } else store({...s,pc},addr,s.r[d]);
      } else if (a>>>11===0x18) multiStore(s,pc,a);
      else if ((a&0xfe00)===0xb400) push(s,pc,a);
      else if (a>>>11===5) {} // CMP immediate; explore both successor paths
      else if (a>>>12===13 && (a>>>8&15)<14) {
        queue.push({...s,pc:pc+4+2*signed(a&255,8),r:s.r.slice(),m:{...s.m},stores:s.stores.slice()});
      } else if (a>>>11===28) {
        s.pc=pc+4+2*signed(a&0x7ff,11);
        if (s.separator===undefined) s.separator=s.pc;
      }
      else if (a>>>8===0x46 && (a&0xc7)===0x86) s.r[14]=s.r[a>>>3&15];
      else if ((a&0xff87)===0x4700) {
        const v=s.r[a>>>3&15];
        if (!(v?.n&1) || v.chain.length!==2 || !(get(s,14)&1)) throw Error('unproved scheduler/return chain');
        read(v.n-1,2); read(get(s,14)-1,2);
        const [owner, slot]=v.chain;
        const writers=s.stores.filter(x=>x.canonical===slot.canonical);
        const owners=s.stores.filter(x=>x.canonical===owner.canonical);
        const escapes=s.stores.filter(x=>(x.value===null ||
          [owner.base,owner.canonical,slot.base,slot.canonical].includes(ram(x.value))) && !owners.includes(x));
        const coherent=s.irqMasked && owners.length===1 && ram(owners[0].value)===slot.canonical &&
          writers.length===1 && writers[0].value===v.n && !escapes.length &&
          owners[0].pc!==writers[0].pc && owner.canonical!==slot.canonical;
        evidence.push({pc, owner, slot, owners, writers, escapes, multiWrites:s.stores.filter(x=>x.kind==='thumb-stmia'||x.kind==='thumb-push'), target:v.n, resume:get(s,14), publisher:s.thumbEntry, separator:s.separator, coherent});
        continue; // private target's body/liveness is a separate obligation.
      } else throw Error('unsupported Thumb');
      queue.push(s);
    } catch(e) { fail({...s,pc},e.message); }
  }
  const signature=x=>JSON.stringify([x.pc,x.owner,x.slot,x.owners[0].pc,x.writers[0].pc,x.target,x.resume,x.publisher,x.separator]);
  const eligible=evidence.length>0 && evidence.every(x=>x.coherent===true) &&
    new Set(evidence.map(signature)).size===1;
  return {eligible,evidence};
}
if(require.main===module) console.log(JSON.stringify(inspect(fs.readFileSync(process.argv[2])),null,2));
module.exports=inspect;
