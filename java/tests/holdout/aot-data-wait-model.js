"use strict";
// Offline experiment. Production Java neither calls nor ships this module.
const assert=require("node:assert/strict"),fs=require("node:fs");
const [file,dir,address,variant,mode,waitValue]=process.argv.slice(2),rom=fs.readFileSync(file),pc0=parseInt(address,16),
    kind=Number(variant),thumb=Number(mode),wait=Number(waitValue),ROM=0x08000000;
const emitted=fs.readdirSync(dir).filter(x=>/^JavaBlock.*\.java$/.test(x))
    .map(x=>fs.readFileSync(dir+"/"+x,"utf8")).join("\n");
function annotate(pc){
    const off=pc-ROM,op=rom.readUInt32LE(off),cond=op>>>28,dst=op>>>12&15;
    if(![0,14].includes(cond)||dst>=13)return null;
    const text=emitted.split(`g.fetchTick(0x${pc.toString(16)},4);`)[1]?.split("g.fetchTick(")[0]??"";
    if((op&0x0f7f0000)===0x051f0000){
        const source=pc+8+((op&0x00800000)?1:-1)*(op&4095),offset=source-ROM;
        if(offset<0xc0||offset+4>rom.length||(source&3))return null;
        const proof=`R[${dst}] = 0x${rom.readUInt32LE(offset).toString(16)};`;
        if(!text.includes(cond===0?`if (g.cond(0x0)) { ${proof} }`:proof))return null;
        return {cond,width:4,source:{literal:source}};
    }
    if((op&0x0ff00fff)===0x05900000&&(op>>>16&15)<13&&text.includes(`R[${dst}] = g.rw(`))
        return {cond,width:4,source:{reg:op>>>16&15}};
    return null;
}
// Model only this fixture's single unbuffered nonsequential word read.
// One internal completion cycle is separate from the data bus address.
function charge(meta,cpsr,regs,wait){
    if(meta.cond===0&&!(cpsr&0x40000000))return 0;
    const a=meta.source.literal??regs[meta.source.reg];
    if(meta.width!==4||wait!==0x14||(a&3))return null;
    if(a>>>24===3)return 1+1;
    if(a>>>24===8)return 1+(1+3)+(1+1);
    return null;
}
function annotateThumb(pc){
    const op=rom.readUInt16LE(pc-ROM),text=emitted.split(`g.fetchTick(0x${pc.toString(16)},2);`)[1]?.split("g.fetchTick(")[0]??"";
    if((op&0xf800)===0x4800){
        const source=((pc+4)&~3)+(op&255)*4,d=(op>>>8)&7,offset=source-ROM;
        if(offset<0xc0||offset+4>rom.length)return null;
        if(!text.includes(`R[${d}] = 0x${rom.readUInt32LE(offset).toString(16)};`))return null;
        return {cond:14,width:4,source:{literal:source}};
    }
    if((op&0xffc0)===0x6800&&text.includes(`R[${op&7}] = g.rw(`))
        return {cond:14,width:4,source:{reg:(op>>>3)&7}};
    return null;
}
if(thumb&&kind===0){
    // Thumb takes a different CFG edge; the dormant loads are not predicated.
    for(let i=0;i<16;i++){
        const pc=pc0+2*i;
        assert.equal(rom.readUInt16LE(pc-ROM)&0xf800,0x4800);
        assert.ok(!emitted.includes(`g.fetchTick(0x${pc.toString(16)},2);`));
    }
    console.log(0);
    process.exit(0);
}
let total=0;
for(let i=0;i<16;i++){
    const pc=pc0+(thumb?2:4)*i;
    const proof=thumb?annotateThumb(pc):annotate(pc);
    assert.ok(proof,"no eligible emitted load at "+pc.toString(16));
    const regs=[];regs[5]=0x03002000;
    // Always print the *unbuffered reference*, not a prefetch prediction.
    if(wait===0x4014)assert.equal(charge(proof,0x4000001f,regs,wait),null);
    const ticks=charge(proof,0x1f,regs,0x14);
    assert.equal(ticks,[0,2,7][kind]);
    if(kind===0)assert.equal(charge(proof,0x4000001f,regs,0x14),7,"same predicated opcode when taken");
    if(kind===1){regs[5]=0x04000000;assert.equal(charge(proof,0x1f,regs,0x14),null,"live address changed");}
    total+=ticks;
}
console.log(total);
