'use strict';
const assert=require('node:assert/strict'),plan=require('./plan');
const rom=Buffer.alloc(0x500,0xff), ROM=0x08000000, k=p=>ROM+p+1;
const seq=(p,ops)=>ops.forEach((op,i)=>rom.writeUInt16LE(op,p+2*i));
const writer=0x220,callee=0x2a0,cb=0x310,call=writer+8,dp=callee-call-4;
seq(writer,[0xb510,0x1c04,0x6860,0x2102,0xf000|((dp>>12)&2047),0xf800|((dp>>1)&2047),
    0x6860,0x4906,0x6081,0xbc10,0xbc01,0x4700]);
seq(callee,[0x1c02,0x3216,0x7011,0x4770]);
seq(cb,[0x4770]);
rom.writeUInt32LE(k(cb),((writer+18)&~3)+24);
const arena={status:'prefix-diagnostic',base:0x02001000,count:4,stride:32,slot:8,active:31};
const root=k(0x100),branch=k(0x180);
const writerBlock={key:k(writer),succs:[]},table={fallback:ROM+0x1d0,transferEntryUnproved:false};
const typed={addr:branch-1,thumb:true,typedThumbTable:table};
const direct={addr:k(writer)-1,thumb:true,auditRoute:{kind:'encoded-target'}};
const blocks=[{key:root,succs:[typed]},{key:branch,succs:[direct]},writerBlock];
const run=(b=blocks,r=new Set([root]),a=[arena])=>plan(rom,b,r,a);
const found=run();
assert.equal(found.count,1);assert.equal(found.rows[0].target,k(cb));
assert.equal(run(blocks,new Set()).count,0);
assert.equal(run(blocks,new Set([branch])).count,0); // bypass the typed table
assert.equal(run(blocks.slice(0,-1)).count,0); // writer not emitted
assert.equal(run([{key:root,succs:[{...typed,typedThumbTable:undefined}]},...blocks.slice(1)]).count,0);
assert.equal(run([{key:root,succs:[{...typed,typedThumbTable:{...table,transferEntryUnproved:true}}]},...blocks.slice(1)]).count,0);
assert.equal(run([{key:root,succs:[{...typed,typedThumbTable:{fallback:table.fallback}}]},...blocks.slice(1)]).count,0);
assert.equal(run([{key:root,succs:[{...typed,typedThumbTable:{...table,fallback:typed.addr|1}}]},...blocks.slice(1)]).count,0);
assert.equal(run(blocks,new Set([root]),[{...arena,slot:12}]).count,0);
for(const overrides of [
    {base:0x02041000},{base:0x02fffe00},{base:0x0203ffe0},{base:0x03007fc0},
    {base:0x02001001},{base:2**32+arena.base},
    {active:8},{active:11},{active:-1},{active:32},{slot:0},{slot:30},{stride:31}
])assert.equal(run(blocks,new Set([root]),[{...arena,...overrides}]).unknown,'ambiguous-input');
for(const base of [0x0203ff80,0x03007f80]){
    assert.equal(run(blocks,new Set([root]),[{...arena,base,active:7}]).count,1);
    assert.equal(run(blocks,new Set([root]),[{...arena,base,active:12}]).count,1);
}
assert.equal(run([...blocks,writerBlock]).unknown,'ambiguous-input');
console.log('PASS audit-only retained candidates reject untyped, bypassed, wrong-slot and not-emitted routes');
