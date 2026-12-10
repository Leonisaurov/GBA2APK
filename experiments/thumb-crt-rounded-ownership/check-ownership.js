"use strict";
// Arithmetic/owner sanity check for explicit fixture metadata, not a
// rediscovery pass and not permission to materialize either ROM region.
const assert=require("node:assert/strict"),fs=require("node:fs");
const [path,dataArg,codeArg]=process.argv.slice(2), rom=fs.readFileSync(path);
const describe=require("../../tools/thumb-gnu-startup-copy").describe;
const cart=0x08000000,ram=0x03000000,limit=0x03007f00;
const dataSource=parseInt(dataArg,16),codeSource=parseInt(codeArg,16);
const data={src:dataSource,dst:0x03001140,end:0x03001145,loads:[0x03001140,0x03001144]};
const code={src:codeSource,dst:0x03001580,end:0x03001584,root:0x03001581};
function check({src,dst,end,loads,root}){
    if(![src,dst,end].every(Number.isInteger)||(src|dst)&3||
        src<cart||src-cart>rom.length||dst<ram||dst>=limit||end<=dst||end>limit)return null;
    const bytes=Math.ceil((end-dst)/4)*4;
    if(bytes>limit-dst||bytes>rom.length-(src-cart))return null;
    if(loads&&root===undefined&&loads.length===bytes/4&&loads.every((v,i)=>v===dst+4*i))
        return {bytes,owner:"scalar-loads"};
    if(root===(dst|1)&&!loads&&bytes===4)return {bytes,owner:"thumb-root"};
    return null;
}
assert.deepEqual(describe(rom),[],"loose transfer loop is not a closed GNU CRT");
assert.deepEqual(check(data),{bytes:8,owner:"scalar-loads"});
assert.deepEqual(check(code),{bytes:4,owner:"thumb-root"});
for(const row of [
    {...data,dst:0x03009140,end:0x03009145}, // IWRAM mirror of the original
    {...data,src:0x09fffffc},
    {...data,end:0xffffffff},
    {...data,src:cart+rom.length-4}, // logical length fits only after a wrong truncation
    {...data,loads:[data.dst]},      // neighboring word never proved
    {...data,loads:undefined,root:data.dst|1}, // data cannot inherit a root from other span
    {...code,root:code.dst},          // wrong ISA state
    {...code,root:code.dst+5},        // outside installed interval
    {...code,root:code.dst|1,loads:[code.dst]}, // conflicting owner
])assert.equal(check(row),null,JSON.stringify(row));
console.log("PASS fixture half-open spans and separate scalar/code owners; alternate owners, mirrors and overflowing spans refused");
