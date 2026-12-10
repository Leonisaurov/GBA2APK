// Original compact emitter execution fixture. No ROM bytes, no compiler build.
"use strict";
const assert=require("node:assert/strict"),{tileTransitionOffsetLane}=require("../world-layout");
for(const bias of [0,0x600]){
    const dir=0x08000500+bias,first=0x08001000+bias,second=first+16,link=0x08000421+bias;
    const code=tileTransitionOffsetLane(dir,2,[
        {base:first,offsets:[0xffff,0,64]},{base:second,offsets:[0xffff,32,96]},
    ],link);
    // The generated fragment uses only Java's fixed switch and int/boolean
    // locals. Run the same branching with observable guest bus stubs.
    const f=new Function("g","R",code.replace("boolean owner","let owner").replace("int base","let base"));
    const run=(row, base, ret, owner, expected, value)=>{
        let events=[];
        const R=[];R[4]=owner;R[5]=row;R[14]=ret;
        f({copyStackWord(o){assert.equal(o,4);return base;},
            readProvedCartHalf(a,v){events.push(["typed",a,v]);return value??v;},
            ldrh(a){events.push(["fallback",a]);return -1;}},R);
        assert.deepEqual(events,expected===-1?[["fallback",row+2]]:[["typed",row+2,expected]]);
        assert.equal(R[1],value??expected);
    };
    run(first,first,link,dir,0xffff);
    run(first+4,first,link,dir+12,0);
    run(second+4,second,link,dir,32,0xffff); // overlay changes value; no forced FFFF branch
    run(second,first,link,dir,-1); // positive cross-table index
    run(first+8,second,link,dir,-1); // signed negative landing on prior frame
    run(first+12,first,link,dir,-1); // stop row, not an offset
    run(first+1,first,link,dir,-1);
    run(first,first+0x02000000,link,dir,-1);
    run(first,first,link-2,dir,-1);
    run(first,first,link,dir+24,-1); // directory terminator
}
console.log("PASS two relocated transition offset lanes, scoped FFFF/offset/overlays and 14 guard misses");
