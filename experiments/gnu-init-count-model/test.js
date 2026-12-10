"use strict";
const assert=require("node:assert/strict"),{run}=require("./model");
const lo=0x03001000,hi=lo+8,ret=0x08000201,a=0x08000101,b=0x08000111,c=0x08000121;
let writes=new Map(),calls=0,reads=0;
const options={start:lo,end:hi,returnTo:ret,
    word:p=>{reads++;return writes.get(p);},
    callback:(target,s)=>{calls++;return {...s,pc:s.returnTo,NZCV:0xf};}};
function set(p,target){writes.set(p,{target,proved:true});}
function reset(){writes.clear();reads=calls=0;set(lo,a);set(lo+4,b);set(hi,c);}
reset();
let result=run({...options,end:lo});
assert.deepEqual(result,{ok:true,count:0,steps:[]});
assert.equal(reads+calls,0);
reset();
result=run(options);
assert.deepEqual(result.steps.map(x=>x.target),[a,b]);
assert.equal(result.count,2);assert.equal(reads,2);assert.equal(calls,2);
assert.equal(result.steps.at(-1).cursor,hi); // hi contains a valid poison pointer, excluded
assert.equal(result.steps.at(-1).index,2);
reset();
result=run({...options,callback:(t,s)=>{if(t===a)set(lo+4,c);return options.callback(t,s);}});
assert.deepEqual(result.steps.map(x=>x.target),[a,c]);
reset();
result=run({...options,callback:(t,s)=>{if(t===a)writes.delete(lo+4);return options.callback(t,s);}});
assert.equal(result.reason,"unknown live mutable word");assert.equal(calls,1);
reset();writes.delete(lo);
assert.equal(run(options).reason,"unknown live mutable word");assert.equal(calls,0);
for(const changed of [
    {end:lo-4},{end:lo+7},{start:lo+1},{start:0,end:0x80000000},
    {start:0xfffffff8,end:0x100000000},{start:0x03009000,end:0x03009008},
    {start:0x03007ff8,end:0x03008000},{knownControl:false}
]){
    reset();assert.equal(run({...options,...changed}).ok,false);assert.equal(reads+calls,0);
}
for(const corrupt of [{cursor:lo},{index:0},{count:1},{pc:ret^1},null]){
    reset();
    result=run({...options,callback:(_,s)=>corrupt===null?null:{...s,pc:ret,...corrupt}});
    assert.equal(result.reason,"callback continuation or preserved registers unknown");assert.equal(reads,1);
}
console.log("PASS GNU counted walker: zero, 2 words, live changed/unknown lanes, malformed intervals and stale return state");
