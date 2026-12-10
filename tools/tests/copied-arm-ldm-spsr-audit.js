"use strict";
const assert=require("node:assert/strict"),{classify}=require("../cpuset-bank-audit"),ROM=0x08000000;
for(const [source,dest] of [[0x440,0x03000900],[0x800,0x02002120]]){
    for(const [opcode,condition,base,writeback] of [
        [0xe8fd8001,14,13,true],[0x18dd8001,1,13,false],[0xe8f48001,14,4,true],
        [0xe8bd8001],[0xf8fd8001],[0xe8fd0001],[0xe8ed8001],
    ]){
        const rom=Buffer.alloc(0x1000),w=(off,word)=>rom.writeUInt32LE(word>>>0,source+off);
        w(0,opcode);w(4,0xe12fff1e);
        const bank={source:ROM+source,dest,bytes:16,entryPoints:[dest]};
        const model=classify(rom,bank,true);
        const evidence=condition===undefined?[]:[
            {site:dest,condition,baseReg:base,writeback,registerMask:0x8001,
                modeSource:"SPSR",targetSource:"memory",proof:"unproved"}];
        assert.deepEqual(model.exceptionReturns,evidence);
        if(condition===14)assert.deepEqual(model.instructions.map(i=>i.offset),[0]);
        if(condition===1)assert.deepEqual(model.instructions.map(i=>i.offset),[0,4]);
        if(condition!==undefined)assert.deepEqual(model.entries,[dest],"no target invented");
        if(base===4)assert.deepEqual(model.unresolved,[dest]);
    }
}
console.log("PASS copied ARM LDM^ audit separates SPSR returns from ordinary LDM, NV, STM and no-PC lists");
