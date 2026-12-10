"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const [report,dest,kind]=process.argv.slice(2);
const audit=JSON.parse(fs.readFileSync(report,"utf8")).installedRamExceptionReturns;
if(kind==="exception"){
    assert.equal(audit.total,1);
    assert.deepEqual(audit.sites,[{
        site:Number(dest)+8,condition:1,baseReg:13,writeback:true,registerMask:0x8001,
        targetSource:"memory",modeSource:"SPSR",proof:"unproved"
    }]);
}else{
    assert.equal(audit.total,0);
    assert.deepEqual(audit.sites,[]);
}
