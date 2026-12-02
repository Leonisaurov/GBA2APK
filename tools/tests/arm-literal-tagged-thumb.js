"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),check=require("node:assert/strict"),
    {execFileSync}=require("node:child_process"),tools=path.resolve(__dirname,".."),base=0x08000000;
const d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-tagged-arm-veneer-"));
try{
    for(const [id,entry,reg,slot,target,change,expected] of [
        ["startup",0xc0,0,0x100,0xcc,null,true],["relocated",0x248,7,0x1e0,0x37a,null,true],
        ["predicated-add",0xc0,0,0x100,0xcc,(op,i)=>i===1?op&0x0fffffff:op,false],
        ["adds",0xc0,0,0x100,0xcc,(op,i)=>i===1?op|0x00100000:op,false],
        ["add-other",0xc0,0,0x100,0xcc,(op,i)=>i===1?op|2:op,false],
        ["load-other",0xc0,0,0x100,0xcc,(op,i)=>i===0?op|0x1000:op,false],
        ["direct-entry-at-add",0xc0,0,0x100,0xcc,null,false],
        ["target-in-header",0xc0,0,0x100,0xbe,null,false],
        ["target-in-pool",0xc0,0,0x100,0x102,null,false],
        ["target-outside",0xc0,0,0x100,0x400,null,false],
        ["unaligned-literal",0xc0,0,0x102,0xcc,null,false]
    ]){
        const b=Buffer.alloc(0x400),w=(p,v)=>b.writeUInt32LE(v>>>0,p),h=(p,v)=>b.writeUInt16LE(v,p);
        const boot=id==="direct-entry-at-add"?entry+4:entry;
        w(0,0xea000000|((boot-8)>>2));b[0xb2]=0x96;
        const delta=slot-entry-8;
        const ops=[(delta<0?0xe51f0000:0xe59f0000)|(reg<<12)|Math.abs(delta),
            0xe2800001|(reg<<16)|(reg<<12),0xe12fff10|reg];
        ops.forEach((op,i)=>w(entry+4*i,change?change(op,i):op));
        if(target+4<=b.length&&target>=0xc0){h(target,0x2439);h(target+2,0xe7fe);}
        w(slot&~3,base+target);
        const input=path.join(d,id+".gba"),out=path.join(d,id),report=out+".json";
        fs.writeFileSync(input,b);
        execFileSync(process.execPath,[path.join(tools,"recompiler.js"),input,"40","--java-dir",out,"--profile",
            path.join(tools,"profile-empty.json"),"--no-cartridge","--audit",report],{stdio:"pipe"});
        const source=fs.readdirSync(out).filter(n=>/^JavaBlock/.test(n)).map(n=>fs.readFileSync(path.join(out,n),"utf8")).join("");
        check.equal(source.includes("case 0x"+(base+target+1).toString(16)+":"),expected,id);
        if(expected&&process.argv[2])fs.cpSync(out,path.join(process.argv[2],id),{recursive:true});
    }
    console.log("PASS two ARM LDR/ADD/BX veneers identify the exact Thumb entry; nine unproved shapes stay out");
}finally{fs.rmSync(d,{recursive:true,force:true});}
