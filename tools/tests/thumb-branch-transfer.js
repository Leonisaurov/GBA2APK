"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process"),root=path.resolve(__dirname,"../..");
const out=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-join-"));
try{
    for(const [id,split,reg,open,bypass,shape] of [
        ["complete",0x220,3,false,false,"bx"],["other-entrance",0x280,5,false,true,"mov"],
        ["unknown-arm",0x2c0,1,true,false,"bx"],["target-pool",0x300,7,"pool",false,"bx"]
    ]){
        const rom=Buffer.alloc(0x500),ROM=0x08000000,w=(p,v)=>rom.writeUInt32LE(v>>>0,p),
            h=(p,v)=>rom.writeUInt16LE(v,p),entry=split-6,join=split+12,transfer=join+2,
            first=0x380,second=0x400,literal=split+0x30;
        const ldr=(p,q)=>0x4800|(reg<<8)|((q-((p+4)&~3))>>2);
        w(0,0xea00007e);rom[0xb2]=0x96;
        w(0x200,0xe59f0000);w(0x204,0xe12fff10);w(0x208,ROM+entry+1);
        h(entry,bypass?0xd008:0x46c0); // Alternate incoming conditional edge directly to BX/MOV PC.
        h(entry+2,0x46c0);h(entry+4,0x42a4);
        h(split,0xd002);                             // BEQ from split to split+8
        h(split+2,ldr(split+2,literal));h(split+4,0x3000|(reg<<8));
        h(split+6,0xe001);                           // B from split+6 to join
        h(split+8,open===true?0x6818|reg:ldr(split+8,literal+4));
        h(split+10,0x3000|(reg<<8));h(join,0x46c0);
        h(transfer,(shape==="bx"?0x4700:0x4687)|(reg<<3));
        w(literal,ROM+first);w(literal+4,ROM+(open==="pool"?literal:second)+1);
        if(shape==="bx"){w(first,0xe3a07045);w(first+4,0xeafffffe);}
        else{h(first,0x2745);h(first+2,0xe7fe);}
        h(second,0x2755);h(second+2,0xe7fe);
        const file=path.join(out,id+".gba"),java=path.join(out,id),report=path.join(out,id+".json");
        fs.writeFileSync(file,rom);
        execFileSync(process.execPath,[path.join(root,"tools/recompiler.js"),file,"64","--java-dir",java,
            "--profile",path.join(root,"tools/profile-empty.json"),"--no-cartridge","--audit",report]);
        const json=JSON.parse(fs.readFileSync(report,"utf8"));
        const row=json.computedThumbTargets.examples.find(x=>x.site===ROM+transfer&&x.source==="branch-alternatives");
        if(open){assert.equal(row,undefined);continue;}
        assert.deepEqual(row,{site:ROM+transfer,targets:[ROM+first+(shape==="bx"?0:1),ROM+second+1],
            kind:shape==="bx"?"bx":"mov-pc",source:"branch-alternatives",split:ROM+split,merge:ROM+join,
            otherIncomingEdgesProvenAbsent:false});
        assert.ok(json.examples.indirect.some(x=>x.site===ROM+transfer),"unknown incoming paths remain visible");
        const code=fs.readdirSync(java).filter(x=>/^JavaBlock.*\.java$/.test(x))
            .map(x=>fs.readFileSync(path.join(java,x),"utf8")).join("\n");
        for(const target of row.targets){
            assert.ok(code.includes("case 0x"+target.toString(16)+":"),"candidate IR emitted in next block");
        }
    }
    console.log("PASS distinct ARM/Thumb destinations; MOV retains Thumb; other entry remains unresolved, unknown arm rejected");
}finally{fs.rmSync(out,{recursive:true,force:true});}
