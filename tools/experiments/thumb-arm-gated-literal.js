"use strict";
// Audit candidate only: do not change the compiled instruction or mark an
// edge resolved until the prologue and target exist in the graphs by mode.
const ROM=0x08000000;
function inspect(b,at){
    const off=at-ROM,fit=(o,n)=>o>=0xc0&&o+n<=b.length,w=o=>b.readUInt32LE(o);
    if(!Number.isInteger(at)||(off&3)||!fit(off-4,12))return null;
    // THUMB BX PC; B back to thunk. In the ARM block, PC=start+8
    // so LDR PC,[PC,#-4] consumes exactly the following aligned word.
    if(w(off-4)!==0xe7fd4778||w(off)!==0xe51ff004)return null;
    const table=off+4,target=w(table),to=target-ROM;
    if((target&3)||!fit(to,4)||to>=off-4&&to<off+8)return null;
    return {gate:(at-4)|1,arm:at,source:ROM+table,target};
}
function witnessed(plan,graph){
    return !!plan&&graph.has(plan.gate)&&graph.has(plan.arm)&&graph.has(plan.target);
}
module.exports={inspect,witnessed};
