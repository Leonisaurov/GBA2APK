"use strict";
const assert=require("node:assert/strict"),collect=require("../irq-table-lowering").collectRegistrations;
const ROM=0x08000000;
function writeSetter(rom,e,table,variant){
    const h=(p,...v)=>v.forEach((n,i)=>rom.writeUInt16LE(n,p+2*i)),
        w=(p,...v)=>v.forEach((n,i)=>rom.writeUInt32LE(n>>>0,p+4*i));
    const tail=e+0xa4,terminal=tail+60,store=e+0x92,literal=e+0xf4;
    const branch=(p,to)=>0xe000|((to-p-4)>>1&2047),beq=(p,to)=>0xd000|((to-p-4)>>1&255);
    const offset=(p,to)=>(to-((p+4)&~3))>>2;
    h(e,0x4b00|offset(e,literal),0x0002,0x6858,0xb510,0x2800,
        beq(e+10,terminal),0x4290,beq(e+14,variant?terminal:tail));
    for(let i=1;i<14;i++){
        let p=e+16+10*(i-1),slot=tail+(variant?(14-i):i)*4;
        h(p,0x6858+128*i,0x2800,beq(p+4,slot),i&1?0x4282:0x4290,beq(p+8,slot));
        h(slot,0x2400|i,branch(slot+2,store+2));
    }
    h(tail,0x2400,branch(tail+2,store+2));
    h(terminal,0x0018,0x2400,branch(terminal+4,store+6));
    h(store,0x240e,0x00e4,0x1918,0x5119,0x191b,0x605a,0xbc10,0xbc02,0x4708);
    w(literal,table);
}
module.exports={writeSetter};
if(require.main===module){
for(let variant=0;variant<2;variant++){
    const rom=Buffer.alloc(0x1000),h=(p,...v)=>v.forEach((n,i)=>rom.writeUInt16LE(n,p+2*i)),
        w=(p,...v)=>v.forEach((n,i)=>rom.writeUInt32LE(n>>>0,p+4*i));
    const e=0x440+variant*0x140,store=e+0x92,literal=e+0xf4,
        table=0x030000c0+variant*0x200,entry=0x210+variant*48,thunk=0x2c0+variant*32,
        target=0x850+variant*16,mask=variant?16:2;
    writeSetter(rom,e,table,variant);
    w(thunk,0xe59fc000,0xe12fff1c,ROM+e+1);
    const loadAt=entry+(variant?4:0),maskAt=entry+(variant?0:4);
    w(loadAt,0xe59f1000|(entry+20-loadAt-8));
    w(maskAt,0xe3a00000|mask);w(entry+8,0xeb000000|((thunk-entry-16)>>2&0xffffff));
    w(entry+20,ROM+target+(variant?1:0));
    if(variant)h(target,0x4770);else w(target,0xe12fff1e);
    assert.deepEqual(collect(rom),[{setter:ROM+e+1,table,slots:15,mask,target:ROM+target+(variant?1:0),call:ROM+entry+8}]);
    for(const [at,val,width] of [[literal,0x06000000,4],[store+6,0x511a,2],[e+16,0x6898,2],[e+20,0xd000,2],
        [thunk+4,0xe12fff1e,4],[maskAt,0xe3a00000,4],[entry+20,0x04000004,4]]){
        const copy=Buffer.from(rom);if(width===2)copy.writeUInt16LE(val,at);else copy.writeUInt32LE(val,at);
        assert.deepEqual(collect(copy),[],at.toString(16));
    }
}
console.log("PASS two IRQ registration layouts, direct ARM/Thumb code pointers and fourteen rejecting mutations");
}
