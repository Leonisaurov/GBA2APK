"use strict";
const assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path"),
    {execFileSync}=require("node:child_process");
const tools=path.join(__dirname,".."),out=fs.mkdtempSync(path.join(os.tmpdir(),"gba-thumb-mirror-"));
try{
    const scenarios=[
        [0x08000600,0x6808,0x80de9234], // canonical control
        [0x0a000600,0x6808,0x80de9234], // WS1 word
        [0x0c000601,0x6808,0x3480de92], // WS2 misaligned ARM7 rotated word
        [0x0a000600,0x8808,0x9234],    // halfword
        [0x0c000600,0x7848,0x92],      // byte, immediate offset 1
        [0x0d000600,0x6808,null],      // exclude EEPROM
        [0x0a0000c4,0x8808,null],      // exclude GPIO/header
        [0x0c000800,0x6808,null],      // exclude physical image end
        [0x0cfffffc,0x6848,null],      // crossing into the EEPROM bank
    ];
    for(const [id,[address,op,value]] of scenarios.entries()){
        const b=Buffer.alloc(0x800),w=(off,n)=>b.writeUInt32LE(n>>>0,off),
            h=(off,n)=>b.writeUInt16LE(n,off),file=path.join(out,id+".gba"),gen=path.join(out,"java"+id);
        w(0,0xea00007e); b[0xb2]=0x96;
        w(0x200,0xe59f0000); w(0x204,0xe12fff10); w(0x208,0x08000301);
        h(0x300,0x491f); h(0x302,op); h(0x304,0xe7fe);
        w(0x380,address); w(0x600,0x80de9234); w(0xc4,0x80de9234);
        fs.writeFileSync(file,b);
        execFileSync(process.execPath,[path.join(tools,"recompiler.js"),file,"32","--java-dir",gen,
            "--profile",path.join(tools,"profile-empty.json"),"--no-cartridge"],{stdio:"pipe"});
        const code=fs.readdirSync(gen).filter(n=>/^JavaBlock.*\.java$/.test(n))
            .map(n=>fs.readFileSync(path.join(gen,n),"utf8")).join("\n");
        const guard="if (R[1] == 0x"+address.toString(16)+") { R[0] = ";
        if(value===null)assert.ok(!code.includes(guard),"unsafe guard "+address.toString(16));
        else assert.ok(code.includes(guard+"0x"+value.toString(16)+"; } else { R[0] = g."),
            "missing guarded value "+address.toString(16)+" / "+op.toString(16));
    }
    console.log("PASS guarded Thumb cartridge mirrors, rotated load and preserved EEPROM/GPIO/image boundaries");
}finally{fs.rmSync(out,{recursive:true,force:true});}
