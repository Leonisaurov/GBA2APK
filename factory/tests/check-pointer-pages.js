"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const compile=new vm.Script(fs.readFileSync(path.join(__dirname,"../node-shim.js"),"utf8"));
const pageSize=131072,base=0x08000000,distinct=524289;
const rom=Buffer.alloc((distinct+8)*4+3,0xff);
// Keep even/odd pointers to the same word as distinct candidates; repeat
// both after a page boundary. Include invalid mode and out-of-range words.
[base+4,base+5,base+6,base+rom.length,base-4].forEach((v,i)=>rom.writeUInt32LE(v,4*i));
for(let i=2;i<distinct;i++)rom.writeUInt32LE(base+4*(i+1),4*(i+3));
rom.writeUInt32LE(base+4,pageSize);
rom.writeUInt32LE(base+5,pageSize*2);
rom.writeUInt32LE(base+8,4*(distinct+5));
rom.writeUInt32LE(base+12,4*(distinct+6));
rom.writeUInt32LE(base+rom.length-2,4*(distinct+7));
const expected=[],seen=new Set();
for(let p=0;p+4<=rom.length;p+=4){
    const w=rom.readUInt32LE(p);
    if(w>=base&&w<base+rom.length&&(w&3)!==2&&!seen.has(w)){
        seen.add(w);expected.push(w);
    }
}
assert.equal(expected.length,distinct);
assert.ok(expected.length>524288);
const calls=[],out={};
const source=`
    let fs=require("fs"), rom=fs.readFileSync("rom.gba");
    let matches=rom.gbaPointerWords();
    let write=(name,value)=>fs.writeFileSync(name,JSON.stringify(value));
    if(blockEarly())for(let w of matches){write("early",w);break;}
    else{
        write("dense",Array.from(matches));
        write("repeat",Array.from(matches));
    }
`;
const bridge={
    size:()=>rom.length,detached:()=>false,snekAssets:()=>false,
    read:name=>{assert.equal(name,"recompiler.js");return source;},
    write:(name,values)=>{out[name]=JSON.parse(values);},
    pointerWords:(start,end)=>{
        assert.ok(start%4===0&&end%4===0&&start>=0&&end>start&&end<=rom.length);
        assert.ok(end-start<=pageSize);calls.push([start,end]);
        const found=[];
        for(let p=start;p<end;p+=4){
            const w=rom.readUInt32LE(p);
            if(w>=base&&w<base+rom.length&&(w&3)!==2)found.push(w);
        }
        return JSON.stringify(found);
    }
};
compile.runInNewContext({bridge,blockLimit:20,blockEarly:()=>true});
assert.equal(out.early,base+4);
assert.deepEqual(calls,[[0,pageSize]]);
calls.length=0;
compile.runInNewContext({bridge,blockLimit:20,blockEarly:()=>false});
assert.deepEqual(out.dense,expected);
assert.deepEqual(out.repeat,expected);
const edges=[];
for(let start=0;start<(rom.length&~3);start+=pageSize)
    edges.push([start,Math.min(start+pageSize,rom.length&~3)]);
assert.deepEqual(calls,[...edges,...edges]);
console.log(`PASS ${expected.length} paged pointers in exact first-seen order, with cross-page dedup and distinct ARM/Thumb tags`);
