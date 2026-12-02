"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const compile=new vm.Script(fs.readFileSync(path.join(__dirname,"../node-shim.js"),"utf8"));
const pageSize=131072,start=192,count=524289,end=start+4*count-1,size=end+3;
const calls=[],output={};
const source=`
let fs=require("fs"),rom=fs.readFileSync("rom.gba"),start=192,end=rom.length-3;
let write=(name,v)=>fs.writeFileSync(name,JSON.stringify(v));
let scan=rom.matchWords(0xe5d42000,start,end);
for(let p of scan){write("first",p);break;}
for(let name of ["whole","again"]){
    let n=0,last=null;for(let p of scan){if(p!==start+4*n)throw Error("order");n++;last=p;}
    write(name,[n,last]);
}
write("exact",rom.matchMaskedWords(0xff000000,0xe5000000,start,end-4,524288).length);
write("overflow",rom.matchWords(0xe5d42000,start,end,524288).length);
write("zero",Array.from(rom.matchWords(0,start,start)));
let rejected=0;for(let f of [()=>rom.matchWords(0,start+1,end),()=>rom.matchWords(0,start,end+1),
                           ()=>rom.matchWords(-1,start,end),()=>rom.matchMaskedWords(0xff,0xffff0000,start,end)]){
    try{f();}catch(e){rejected++;}
}
write("rejected",rejected);
`;
compile.runInNewContext({blockLimit:20,bridge:{
    size:()=>size,detached:()=>false,snekAssets:()=>false,
    read:name=>{assert.equal(name,"recompiler.js");return source;},
    write:(name,value)=>{output[name]=JSON.parse(value);},
    matchMaskedWords:(mask,value,from,to)=>{
        assert.ok(from%4===0&&from>=start&&to>from&&to<=end&&to-from<=pageSize);
        assert.ok(mask===0xffffffff&&value===0xe5d42000||mask===0xff000000&&value===0xe5000000);
        calls.push([from,to]);return JSON.stringify(Array.from({length:Math.ceil((to-from)/4)},(_,i)=>from+4*i));
    }
}});
const pages=stop=>{
    const intervals=[];
    for(let lo=start;lo<stop;lo+=pageSize)intervals.push([lo,Math.min(lo+pageSize,stop)]);
    return intervals;
};
assert.deepEqual(output,{first:start,whole:[count,end-3],again:[count,end-3],exact:524288,overflow:0,zero:[],rejected:4});
assert.deepEqual(calls,[pages(end)[0],...pages(end),...pages(end),...pages(end-4),...pages(end)]);
console.log("PASS 524289 word matches; repeatable ordering, exact recognizer limits and early termination");
