'use strict';
// Frozen test-only proof source. Invalid, ambiguous or unresolved paths produce no proposed root.
const inspect=require('./retained-inspector');
module.exports=function plan(rom){
 if(!Buffer.isBuffer(rom)||rom.length>0x1000)return [];
 const r=inspect(rom);
 if(!r.eligible||r.evidence.length!==1)return [];
 const q=r.evidence[0];
 if(!q.coherent||q.writers.length!==1||q.owners.length!==1||q.escapes.length||
    !Number.isInteger(q.target)||!(q.target&1)||q.writers[0].value!==q.target||
    q.writers[0].canonical!==q.slot.canonical||q.owners[0].canonical!==q.owner.canonical) return [];
 const off=(q.target&~1)-0x08000000;
 if(off<0xc0||off+2>rom.length)return [];
 return [q.target];
};
