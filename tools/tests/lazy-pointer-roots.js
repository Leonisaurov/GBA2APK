"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {spawnSync}=require("node:child_process");
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"gba-lazy-pointer-")),base=0x08000000;
try{
    const rom=Buffer.alloc(0x220000),w=(p,v)=>rom.writeUInt32LE(v>>>0,p);
    const b=(from,to)=>w(from,0xea000000|((to-from-8)>>2&0xffffff));
    b(0,0x100); b(0x100,0x100); rom[0xb2]=0x96;
    w(0x44,base+0x600); w(0x48,base+0x501); w(0x4c,base+0x300); w(0x50,base+0x600);
    b(0x600,0x640);b(0x640,0x640);b(0x300,0x300);rom.writeUInt16LE(0x4770,0x500);
    for(let i=0;i<524289;i++)w(0x4000+4*i,base+0x1000+4*i);
    const game=path.join(tmp,"synthetic.gba");
    fs.writeFileSync(game,rom);
    for(const thumb of [false,true]){
        const dest=path.join(tmp,"code-"+thumb),profile=path.join(tmp,thumb+".profile.json"),audit=dest+".json";
        const profileData={seeds:[],relocations:[]};
        if(thumb)profileData.thumbCodeRange=[base+0x500,base+0x510];
        fs.writeFileSync(profile,JSON.stringify(profileData));
        const run=spawnSync(process.execPath,[path.resolve(__dirname,"../recompiler.js"),
            game,"3","--java-dir",dest,"--profile",profile,"--no-cartridge","--audit",audit],{
            encoding:"utf8",stdio:["ignore","pipe","pipe"]
        });
        assert.equal(run.status,0,run.stderr);
        assert.match(run.stderr,/semillas de punteros examinadas: 1; bloques: 3/);
        const report=JSON.parse(fs.readFileSync(audit,"utf8"));
        assert.equal(report.translatedBlocks,3);
        assert.equal(report.budgetReached,true);
        assert.deepEqual(report.coverage.directBudgetFrontier.examples,thumb?[{
            from:base+0x600,site:base+0x600,target:base+0x640,
            isa:"arm",phase:"pointer-scan",limit:3
        }]:[]);
    }
    console.log("PASS dense speculative roots preserve depth-first discovery and priority callback budget");
}finally{fs.rmSync(tmp,{force:true,recursive:true});}
