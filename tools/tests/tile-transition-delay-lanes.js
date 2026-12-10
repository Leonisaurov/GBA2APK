"use strict";
const assert=require("node:assert/strict"),{tileTransitionDelayLane}=require("../world-layout");
for(const [bias,arena] of [[0,0x03001008],[0x600,0x02002808]]){
    const dir=0x08000500+bias,first=0x08001000+bias,second=first+16,link=0x08000421+bias;
    const frames=[{base:first,delays:[3,11,7,0]},{base:second,delays:[9,1,4,0]}];
    for(const advance of [false,true]){
        const code=tileTransitionDelayLane(dir,2,frames,link,arena,advance);
        const f=new Function("g","R",code.replace("boolean owner","let owner").replace("int task","let task"));
        const run=(addr,base,want,{target=arena+40,root=dir+12,lr=link,overlay}={})=>{
            const events=[],R=[];R[0]=addr;R[4]=target;R[5]=base;R[6]=root;R[14]=0x08002223;
            f({copyStackWord(o){assert.equal(o,12);return lr;},
                readProvedCartByte(a,v){events.push(["typed",a,v]);return overlay??v;},
                rb(a){events.push(["fallback",a]);return -1;}},R);
            assert.deepEqual(events,want===-1?[["fallback",addr]]:[["typed",addr,want]]);
            assert.equal(R[0],overlay??want);
        };
        run(first,first,advance?-1:3);
        run(first+4,first,11);
        run(second+8,second,4,{overlay:29});
        run(first+12,first,advance?0:-1);
        if(advance)run(first+12,first,0,{overlay:9});
        run(second,first,-1); // other table via an index out of range
        run(first+8,second,-1); // signed underflow into prior table
        run(first+5,first,-1); // reserved lane
        run(first+4,first,-1,{target:arena+3});
        run(first+4,first,-1,{target:arena+640});
        run(first+4,first,-1,{target:arena+(arena>>>24===3?0x8000:0x40000)});
        run(first+4,first,-1,{root:dir+24});
        run(first+4,first,-1,{lr:link-2});
    }
}
console.log("PASS independent transition delays, active and advance including overlay on terminal, two layouts");
