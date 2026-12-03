"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {inspect}=require("./inspect");
const parse=(layout,bad)=>inspect(fs.readFileSync(path.join(process.argv[2],`${layout}-${bad}.gba`)));
const expected=[
    [0x02001100,8,0x02006000,5,28,2,0x02006038,16,4,45],
    [0x03001100,12,0x03002600,6,44,3,0x03002684,4,20,75],
];
const targets=[];
for(let p=0;p<2;p++){
    const i=parse(p,0);
    assert.ok(i.ok,i.reason);
    assert.deepEqual([i.owner,i.ownerField,i.arena,i.count,i.stride,i.index,i.row,i.helperWrite,i.callbackRead,i.marker],expected[p]);
    targets.push(i.target);
    for(const [bad,reason] of [[1,"owner alias or wrong reload"],[2,"helper may mutate owner or escape"],[3,"wrong callback field"]])
        assert.deepEqual(parse(p,bad),{ok:false,reason});
}
assert.notEqual(...targets);
console.log("PASS 2 separately relocated owners and 6 linked same-owner/helper/neighbor controls");
