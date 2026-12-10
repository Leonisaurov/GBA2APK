"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm"),path=require("node:path");
const file=path.join(__dirname,"../node-shim.js");
const compile=new vm.Script(fs.readFileSync(file,"utf8"));
const PAGE=131072, size=2*PAGE+19;
const known=[2,PAGE-2,PAGE,PAGE+2,2*PAGE-2,2*PAGE,2*PAGE+16];
const source=`
const rom=require("fs").readFileSync("rom.gba");
const write=(name,values)=>require("fs").writeFileSync(name,JSON.stringify(values));
write("even",Array.from(rom.matchHalfwords(65535,8736,2,rom.length-1)));
const odd=rom.matchHalfwords(65535,8736,1,rom.length-2);
write("odd",Array.from(odd));
write("repeated",Array.from(odd));
write("end",Array.from(rom.matchHalfwords(65535,8736,rom.length-1,rom.length-1)));
const short=rom.matchHalfwords(65535,8736,1,rom.length-1)[Symbol.iterator]();
write("first",short.next().value);
short.return();
let rejected=false;try{Array.from(rom.matchHalfwords(65535,8736,2,rom.length));}catch(e){rejected=true;}
write("rejected",rejected);
`;
const touched=[],out={};
compile.runInNewContext({blockLimit:20,bridge:{
    size:()=>size,detached:()=>false,snekAssets:()=>false,
    read:name=>{assert.equal(name,"recompiler.js");return source;},
    write:(name,value)=>{out[name]=JSON.parse(value);},
    matchHalfwords:(mask,value,from,to)=>{
        assert.equal(mask,65535);assert.equal(value,8736);
        assert.ok(to-from<=PAGE && to>from && to<=size-1);
        touched.push([from,to]);
        return JSON.stringify(known.filter(n=>n>=from&&n<to));
    }
}});
assert.deepEqual(out,{even:known,odd:known,repeated:known,end:[],first:2,rejected:true});
assert.deepEqual(touched,[[2,PAGE+2],[PAGE+2,2*PAGE+2],[2*PAGE+2,size-1],
    [1,PAGE+1],[PAGE+1,2*PAGE+1],[2*PAGE+1,size-2],
    [1,PAGE+1],[PAGE+1,2*PAGE+1],[2*PAGE+1,size-2],[1,PAGE+1]]);
console.log("PASS three pages with aligned and odd starts, excluded ends, repeatable iteration, and no fetch after early exit");
