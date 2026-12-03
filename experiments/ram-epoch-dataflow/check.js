"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),{attribute}=require("./audit");
const [, ,layout,...paths]=process.argv,base=0x08000000,variant=layout==="reordered";
for(const [i,path] of paths.entries()){
    const b=fs.readFileSync(path),result=attribute(b);
    a.equal(result.reject,null);
    const active=variant?0x03002400:0x03002000;
    a.deepEqual(result.proofs.map(p=>p.image.tag),[active+1,active+1-i]);
    a.notEqual(result.proofs[0].identity,result.proofs[1].identity);
    const {installer:x,image}=result.proofs[1];
    a.equal(x.site,base+(variant?0x114:0x110));
    a.deepEqual([x.base,x.list,x.caller],variant?[10,[3,6,7],11]:[9,[0,2,5],12]);
    a.deepEqual(x.definitions.map(pc=>pc-x.site),variant?[-12,-4,-8,-16]:[-16,-12,-8,-4]);
    const edited=(pc,word,buffer=b)=>{
        buffer=Buffer.from(buffer);buffer.writeUInt32LE(word>>>0,pc-base);
        return buffer;
    };
    const refuse=(b,reason)=>{
        const {proofs,reject}=attribute(b);a.equal(proofs.length,0);a.equal(reject.reason,reason);
    };
    // A conditional bypass into the live BX gives two syntactic successors;
    // this bounded proof deliberately refuses instead of choosing one.
    const branchPc=x.site-16, branch=0x1a000000|(((x.call-branchPc-8)>>2)&0xffffff);
    refuse(edited(branchPc,branch),"unexpected-control-or-effect");
    refuse(edited(x.call,0xe12fff14),"installer-call-dataflow");
    refuse(edited(x.pools[4],image.tag^1),"unclosed-donor-or-mode");
    // Swap actual source and count producers; ARM STM still assigns ascending
    // registers to SAD/DAD/CNT irrespective of their spelling/order in source.
    const sourcePool=x.pools[1],countPool=x.pools[3];
    refuse(edited(sourcePool,b.readUInt32LE(countPool-base),
        edited(countPool,b.readUInt32LE(sourcePool-base))),"installer-operands");
    // Remove one operand's reaching definition and duplicate another.
    const prior=b.readUInt32LE(x.definitions[1]-base),dup=(prior&~0xf000)|(x.list[1]<<12);
    refuse(edited(x.definitions[1],dup),"installer-definitions");
    console.log("PASS",layout,i?"Thumb→ARM":"Thumb→Thumb",
        "site="+x.site.toString(16),"caller=r"+x.caller,"unresolved entry/caller/ISA/producer order/duplicate");
}
