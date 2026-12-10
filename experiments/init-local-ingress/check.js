"use strict";
const fs=require("node:fs"),assert=require("node:assert/strict"),base=0x08000000;
const {prove}=require("./local-cfg"),{discover}=require("../compiler-holdout-init-order/rom-root");
const rom=fs.readFileSync(process.argv[2]),positive=prove(rom);
assert.ok(positive.ok);
const [pre]=positive.plans,from=positive.start+2,site=pre.site-base,cond=pre.compare-base+2;
function rejectAt(to,kind,message){
    const bad=Buffer.from(rom),delta=(to-from-4)>>1;
    if(kind==="b")bad.writeUInt16LE(0xe000|(delta&2047),from);
    else{
        const d=to-from-4;
        bad.writeUInt16LE(0xf000|((d>>12)&2047),from);
        bad.writeUInt16LE(0xf800|((d>>1)&2047),from+2);
    }
    assert.equal(discover(bad).length,2,"original local-shape matcher blind to "+message);
    assert.deepEqual(prove(bad),{ok:false,reason:message});
}
rejectAt(site,"b","side entry to cursor");
rejectAt(cond,"b","side entry after compare");
rejectAt((pre.rows[0]&~1)-base,"bl","unexpected call");
console.log("PASS bounded local CFG; three lateral edges missed by the shape-only matcher are refused");
