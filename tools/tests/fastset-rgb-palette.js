"use strict";
const fs=require("node:fs"),path=require("node:path"),os=require("node:os"),assert=require("node:assert/strict"),
    {execFileSync}=require("node:child_process"),tools=path.resolve(__dirname,"..");
const d=fs.mkdtempSync(path.join(os.tmpdir(),"gba-fastset-palette-"));
try{
    for(const thumb of [false,true])for(const [name,src,dst,count,reserved,expected] of [
        ["copy",0x340,0x05000004,8,false,true],["round",0x340,0x05000004,7,false,false],
        ["fill",0x340,0x05000004,0x1000008,false,true],
        ["fill-incomplete",0x340,0x05000004,0x1000007,false,false],
        ["fill-boundary",0x3fc,0x050003e0,0x1000008,false,true],
        ["fill-literal-alias",0x300,0x05000004,0x1000008,false,false],["reserved",0x340,0x05000004,8,true,false],
        ["range",0x340,0x050003e4,8,false,false],["unaligned",0x342,0x05000004,8,false,false],
        ["literal-alias",0x300,0x05000004,8,false,false],["boundary",0x3e0,0x050003e0,8,false,true]
    ]){
        const b=Buffer.alloc(0x400),w=(p,x)=>b.writeUInt32LE(x>>>0,p),h=(p,x)=>b.writeUInt16LE(x,p);
        w(0,0xea00007e);b[0xb2]=0x96;
        if(thumb){
            w(0x200,0xe59f3000);w(0x204,0xe12fff13);w(0x208,0x08000281);
            [0x481f,0x4920,0x4a20,0xdf0c,0xe7fe].forEach((x,i)=>h(0x280+2*i,x));
        }else{
            [0xe59f00f8,0xe59f10f8,0xe59f20f8,0xef0c0000,0xeafffffe].forEach((x,i)=>w(0x200+i*4,x));
        }
        for(let i=0;i<(count&0x1000000?2:16);i++)h(src+2*i,((i*2)|(((15-i)*2)<<5)|(i<<10))|(reserved&&i===15?0x8000:0));
        w(0x300,0x08000000+src);w(0x304,dst);w(0x308,count);
        const id=(thumb?"thumb-":"arm-")+name,file=path.join(d,id+".gba"),out=path.join(d,id),audit=out+".json";
        fs.writeFileSync(file,b);
        execFileSync(process.execPath,[path.join(tools,"recompiler.js"),file,"48","--java-dir",out,"--profile",
            path.join(tools,"profile-empty.json"),"--no-cartridge","--audit",audit],{stdio:"pipe"});
        const report=JSON.parse(fs.readFileSync(audit,"utf8"));
        assert.equal(report.semanticRecovery.typedOperations.rgbPaletteTransfers.emissionSites,Number(expected),id);
        if(expected&&process.argv[2])fs.cpSync(out,path.join(process.argv[2],id),{recursive:true});
    }
    console.log("PASS ARM/Thumb FastSet palettes: fixed word groups, bounds, alignment, ownership and lossless RGB");
}finally{fs.rmSync(d,{recursive:true,force:true});}
