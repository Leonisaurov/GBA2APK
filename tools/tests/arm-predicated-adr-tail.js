"use strict";
const fs=require("node:fs"),os=require("node:os"),path=require("node:path"),assert=require("node:assert/strict"),
    {execFileSync}=require("node:child_process");
const tools=path.resolve(__dirname,".."),base=0x08000000;
const fixtures=process.argv[2]==="--fixtures"?process.argv[3]:null;
const output=fixtures?null:process.argv[2];
if(process.argv[2]==="--fixtures"&&!fixtures)throw Error("missing fixture directory");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-predicated-adr-"));
try{
    for(const [name,target,thumb,change,present] of [
        ["arm-forward",0x2c0,false,null,true],
        ["arm-back",0x1e0,false,null,true],
        ["thumb",0x258,true,null,true],
        ["predicated-producer",0x2c0,false,(b,w)=>w(0x200,b.readUInt32LE(0x200)&0x0fffffff),false],
        ["wrong-register",0x2c0,false,(b,w)=>w(0x204,0x112fff14),false],
        ["misaligned-arm",0x2c2,false,null,false],
        ["outside",0x2c0,false,(b,w)=>w(0x200,0xe28f3c04),false],
        ["literal-arm",0x2c0,false,(b,w)=>{w(0x200,0xe59f30f8);w(0x300,base+0x2c0);},true],
        ["literal-thumb",0x258,true,(b,w)=>{w(0x200,0xe51f3048);w(0x1c0,base+0x259);},true],
        ["literal-conditional",0x2c0,false,(b,w)=>{w(0x200,0x059f30f8);w(0x300,base+0x2c0);},false],
        ["literal-misaligned",0x2c0,false,(b,w)=>{w(0x200,0xe59f30fa);w(0x300,base+0x2c0);},false],
        ["literal-writeback",0x2c0,false,(b,w)=>{w(0x200,0xe5bf30f8);w(0x300,base+0x2c0);},false],
        ["literal-in-header",0x2c0,false,(b,w)=>{w(0x200,0xe51f314c);w(0xbc,base+0x2c0);},false],
        ["literal-at-fallthrough",0x2c0,false,(b,w)=>{w(0x200,0xe59f3000);w(0x208,base+0x2c0);},false],
        ["literal-target-self",0x2c0,false,(b,w)=>{w(0x200,0xe59f30f8);w(0x300,base+0x300);},false],
    ]){
        const rom=Buffer.alloc(0x400),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
        w(0,0xea00007e);rom[0xb2]=0x96;
        const delta=target+Number(thumb)-0x208;
        w(0x200,(delta<0?0xe24f3000:0xe28f3000)|Math.abs(delta));
        w(0x204,0x112fff13); // BXNE r3, or sequential r4=23
        w(0x208,0xe3a04017);w(0x20c,0xeafffffe);
        if(target%4===0){
            if(thumb){rom.writeUInt16LE(0x242a,target);rom.writeUInt16LE(0xe7fe,target+2);}
            else{w(target,0xe3a0402a);w(target+4,0xeafffffe);}
        }
        if(change)change(rom,w);
        const file=path.join(tmp,name+".gba"),out=path.join(tmp,name),report=out+".json";
        fs.writeFileSync(file,rom);
        if(fixtures)fs.copyFileSync(file,path.join(fixtures,"arm-predicated-bx-"+name+".gba"));
        execFileSync(process.execPath,[path.join(tools,"recompiler.js"),file,"64","--java-dir",out,
            "--profile",path.join(tools,"profile-empty.json"),"--no-cartridge","--audit",report],{stdio:"pipe"});
        const audit=JSON.parse(fs.readFileSync(report,"utf8"));
        assert.equal(audit.coverage.indirectTransfers.predicatedArm.emittedSites,present?0:1,name);
        const java=fs.readdirSync(out).filter(f=>/^JavaBlock/.test(f)).map(f=>fs.readFileSync(path.join(out,f),"utf8")).join("");
        if(present){
            assert.match(java,new RegExp("0x"+(base+target+Number(thumb)).toString(16)+":"));
            if(output)fs.cpSync(out,path.join(output,name),{recursive:true});
        }
    }
    console.log("PASS predicated ADR or literal LDR/BX discovers aligned ARM and Thumb targets and rejects ten unproved forms");
}finally{fs.rmSync(tmp,{recursive:true,force:true});}
