"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),
    vm=require("node:vm"),crypto=require("node:crypto"),{execFileSync}=require("node:child_process");
const [bundle,fixtures,out,retention]=process.argv.slice(2),root=path.resolve(__dirname,"../..");
assert.ok(retention===undefined||retention==="--discard-verified-node");
const compiled=new vm.Script(fs.readFileSync(path.join(bundle,"node-shim.js"),"utf8"),{filename:"node-shim.js"});
const names=fs.readdirSync(fixtures).filter(n=>n.endsWith(".gba")).sort();
assert.ok(names.length>0);
for(const name of names){
    const file=path.join(fixtures,name),rom=fs.readFileSync(file),stem=path.basename(name,".gba");
    const jsDir=path.join(out,"shim",stem),nodeDir=path.join(out,"node",stem);
    fs.mkdirSync(jsDir,{recursive:true});
    const words=(start,end)=>{const result=[];
        assert.ok(start>=0&&end>=start&&end<=(rom.length&~3)&&(start&3)===0&&(end&3)===0&&end-start<=131072);
        for(let i=start;i<end;i+=4){
            const v=rom.readUInt32LE(i),offset=v-0x08000000;
            if(offset>=0&&offset<rom.length&&(v&3)!==2)result.push(v);
        }return JSON.stringify(result);};
    const match=(mask,value,start,end,step)=>{
        assert.ok(start>=0&&end>=start&&end<=rom.length-step+1);
        const found=[];
        for(let i=start;i<end;i+=step){
            const valueAt=step===4?rom.readUInt32LE(i):rom.readUInt16LE(i);
            if(((valueAt&mask)>>>0)===value){
                if(found.length===524288)throw Error("bridge match cap reached");
                found.push(i);
            }
        }
        return JSON.stringify(found);
    };
    const bridge={
        detached:()=>true,snekAssets:()=>false,size:()=>rom.length,
        word:i=>rom.readUInt32LE(i),half:i=>rom.readUInt16LE(i),octet:i=>rom.readUInt8(i),
        erasedTailStart:()=>{
            let end=rom.length;
            while(end>0xc0&&rom.readUInt8(end-1)===255)end--;
            return end;
        },
        pointerWords:words,indexOfAscii:s=>rom.indexOf(s,0,"ascii"),
        matchWords:(value,start,end)=>match(0xffffffff,value,start,end,4),
        matchMaskedWords:(mask,value,start,end)=>match(mask,value,start,end,4),
        matchHalfwords:(mask,value,start,end)=>match(mask,value,(start+1)&~1,end,2),
        ascii:(a,b)=>rom.toString("ascii",a,b),
        sha256:()=>crypto.createHash("sha256").update(rom).digest("hex"),
        read:n=>{assert.equal(n,path.basename(n));return fs.readFileSync(path.join(bundle,n),"utf8");},
        write:(n,s)=>{assert.equal(n,path.basename(n));fs.writeFileSync(path.join(jsDir,n),s,{flag:"wx"});},
        log:()=>{},
        writePcmWav:()=>assert.fail("un fixture no debe pedir PCM")
    };
    compiled.runInNewContext({bridge,blockLimit:180},{timeout:10000});
    execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),file,"180","--java-dir",nodeDir,
        "--profile",path.join(bundle,"profile.json"),"--no-cartridge","--typed-crt","--record-cursors",
        "--mono-glyphs","--local-arm-dispatch","--bios-visual","--irq-bootstrap"],{stdio:"pipe"});
    const files=fs.readdirSync(nodeDir).sort();
    assert.deepEqual(fs.readdirSync(jsDir).sort(),files,stem);
    for(const f of files)assert.deepEqual(fs.readFileSync(path.join(jsDir,f)),fs.readFileSync(path.join(nodeDir,f)),stem+"/"+f);
    // The contract runner consumes the shim build only. Keep each Node
    // output until its parity comparison succeeds, then release that space.
    if(retention==="--discard-verified-node")fs.rmSync(nodeDir,{recursive:true});
}
console.log(`PASS ${names.length} fixtures emiten el mismo Java por el shim y Node`);
