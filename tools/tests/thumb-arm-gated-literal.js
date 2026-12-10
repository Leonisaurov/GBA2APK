"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),{inspect,witnessed}=require("../experiments/thumb-arm-gated-literal");
const ROM=0x08000000;
for(let i=0;i<2;i++){
    const b=Buffer.alloc(0xc00),gate=0x160+i*0x140,at=gate+4,target=0x450+i*0x230,w=(p,v)=>b.writeUInt32LE(v>>>0,p);
    w(gate,0xe7fd4778);w(at,0xe51ff004);w(at+4,ROM+target);w(target,0xe12fff1e);
    const p=inspect(b,ROM+at);
    assert.deepEqual(p,{gate:(ROM+gate)|1,arm:ROM+at,source:ROM+at+4,target:ROM+target});
    const exact=new Set([p.gate,p.arm,p.target]);
    assert.equal(witnessed(p,exact),true);
    for(const key of exact){const wrong=new Set(exact);wrong.delete(key);wrong.add(key^1);assert.equal(witnessed(p,wrong),false);}
    for(const [o,v] of [[gate,0xe7fd4718],[gate,0x46c04778],[at,0x151ff004],[at,0xe59ff004],
        [at+4,ROM+target+1],[at+4,ROM+target+2],[at+4,ROM+at+4],[at+4,0x03000000],[at+4,ROM+b.length]]){
        const n=Buffer.from(b);n.writeUInt32LE(v>>>0,o);assert.equal(inspect(n,ROM+at),null);
    }
}
if(process.argv[2]){
    const b=fs.readFileSync(process.argv[2]);
    for(const arg of process.argv.slice(3)){
        const at=Number(arg),p=inspect(b,at);
        assert.ok(p);console.log(Object.fromEntries(Object.entries(p).map(([k,v])=>[k,"0x"+v.toString(16)])));
    }
}
console.log("PASS two relocated audit witnesses; reject mode, condition, gate, pool overlap and unproved target");
