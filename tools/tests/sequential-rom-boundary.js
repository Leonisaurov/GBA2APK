"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),a=require("node:assert/strict"),
    {execFileSync}=require("node:child_process"),tools=path.resolve(__dirname,".."),base=0x08000000;
const d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-end-flow-"));
try{
    for(const [name,length,thumb,complete] of [["thumb-empty",0x302,true,false],["thumb-odd",0x303,true,false],
        ["arm-half",0x306,false,false],["thumb-complete",0x30a,true,true]]){
        const b=Buffer.alloc(length),w=(o,x)=>b.writeUInt32LE(x>>>0,o),h=(o,x)=>b.writeUInt16LE(x,o);
        w(0,0xea00007e);b[0xb2]=0x96;w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,base+0x300+Number(thumb));
        if(thumb)h(0x300,0xf000);else w(0x300,0xe3a02007);
        if(length===0x303)b[0x302]=255;
        if(complete){h(0x302,0xf802);h(0x304,0xe7fe);h(0x308,0x4770);}
        const input=path.join(d,name+".gba"),out=path.join(d,name),report=out+".json";
        fs.writeFileSync(input,b);
        execFileSync(process.execPath,[path.join(tools,"recompiler.js"),input,"40","--java-dir",out,"--profile",
            path.join(tools,"profile-empty.json"),"--no-cartridge","--audit",report],{stdio:"pipe"});
        const r=JSON.parse(fs.readFileSync(report,"utf8"));
        const source=fs.readdirSync(out).filter(s=>/^JavaBlock/.test(s))
            .map(s=>fs.readFileSync(path.join(out,s),"utf8")).join("");
        if(complete){a.match(source,/R\[15\] = 0x0?8000308;/);a.match(source,/case 0x8000309:/);}
        else {
            const next=thumb?0x302:0x304;
            a.match(source,new RegExp("R\\[15\\] = 0x"+(base+next).toString(16)+";"),name);
            a.ok(r.examples.externalDirectEdges.some(x=>x.kind==="sequential-past-rom"&&x.site===base+0x300&&
                x.target===base+next+Number(thumb)),name);
            a.ok(!source.includes("case 0x"+(base+next+Number(thumb)).toString(16)+":"),name);
        }
        if(process.argv[2])fs.cpSync(out,path.join(process.argv[2],name),{recursive:true});
    }
    console.log("PASS truncated Thumb BL and ARM tails publish their next PC; complete Thumb BL still reaches callee");
}finally{fs.rmSync(d,{recursive:true,force:true});}
