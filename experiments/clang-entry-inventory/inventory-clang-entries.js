"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs");
const [romPath,nmPath,relocPath]=process.argv.slice(2);
const rom=fs.readFileSync(romPath),relocs=fs.readFileSync(relocPath,"utf8");
const sym=Object.fromEntries(fs.readFileSync(nmPath,"utf8").trim().split(/\n/).map(l=>{
    const [key,_,value,size]=l.trim().split(/\s+/);return [key,{at:parseInt(value,16),size:parseInt(size,16)}];
}));
const ROM=0x08000000, target=sym.tail_entry.at, provider=sym.entry_source.at;
function word(a){
    assert.ok(Number.isInteger(a)&&a>=ROM+0xc0&&!(a&3)&&a+4<=ROM+rom.length);
    return rom.readUInt32LE(a-ROM);
}
const rawHits=[];
for(let i=0xc0;i+4<=rom.length;i+=4)if(rom.readUInt32LE(i)===target)rawHits.push(ROM+i);
const opMask=(op,mask)=>(op&mask)>>>0;
const branch=(at,op)=>at+8+((op<<8)>>6);
const sameTail=[0xe5910000,0xe3100001,0x1222200c,0xe0820000,0xe5810000,0xe12fff1e];
assert.ok(sameTail.every((op,i)=>word(target+4*i)===op),"must be genuine Clang shared tail");
const bootCallers=[];
for(let at=sym.boot.at;at<sym.hang.at;at+=4){
    const op=word(at);
    if(op>>>24===0xeb&&branch(at,op)===provider)bootCallers.push(at);
}
assert.equal(bootCallers.length,1,"fixture has a linked direct caller to the provider");
let evidence=null;
const n=sym.entry_source.size;
assert.ok(n>0&&n<=48&&!(n&3));
for(let at=provider;at<provider+n;at+=4){
    const op=word(at);
    if((op>>>24===0xea||op>>>24===0xeb)&&branch(at,op)===target){
        assert.match(relocs,/R_ARM_(?:CALL|JUMP24)\s+tail_entry\s*$/m);
        assert.equal(evidence,null);evidence={kind:"direct-incoming",source:at,target};
    }
}
if(!evidence){
    const first=word(provider),load=word(provider+4),branchOp=word(provider+8);
    const reg=(load>>>12)&15;
    assert.ok(reg<13&&load===(0xe5900000|reg<<16|reg<<12)>>>0&&
        branchOp===(0xe12fff10|reg)>>>0&&n>=12,"require exact linked register path");
    const literalForm=(0xe59f0000|reg<<12)>>>0;
    if(opMask(first,0xfffff000)===literalForm){
        const pool=provider+8+(first&4095),slot=word(pool);
        assert.equal(slot,sym.target_slot.at);
        assert.equal(word(slot),target);
        assert.match(relocs,/R_ARM_ABS32\s+tail_entry\s*$/m);
        evidence={kind:"materialized-callback-candidate",source:provider+8,target,slot};
    }else{
        assert.equal(first,(0xe3a00403|reg<<12)>>>0,"exact IWRAM publisher");
        assert.doesNotMatch(relocs,/\btail_entry\b/);
        evidence={kind:"unresolved-register-incoming",source:provider+8,slot:0x03000000};
    }
}
console.log(JSON.stringify({bootCaller:bootCallers[0],provider,evidence,rawHits,
    safeToAssumeNoAdditionalEntries:false}));
