"use strict";
const candidateOffsets=require("./halfword-candidates");

// Reconoce un ABI de PCM directo en Thumb, no una dirección o título de ROM.
// Las dos variantes usan pasos distintos de DMA y Timer por canal.
const fs=require("node:fs");
const BASE=0x08000000;
function findLoaders(rom){
    const matches=[];
    const u16=off=>rom.readUInt16LE(off), u32=off=>rom.readUInt32LE(off);
    for(const off of candidateOffsets(rom,0xffff,0x1c03,0xc0,rom.length-59)){
        if(u16(off)!==0x1c03 || u16(off+18)!==0x6899)continue;
        for(const channel of [0,1]){
            let counters=null;
            // R3 captura el descriptor, cuyos campos +8, +4 y +0 se
            // consumen en DMA/FIFO, contador y temporizador respectivamente.
            const opcodes=[
                0x1c03,0x4800,0x8841,0x4a00,0x4311,0x8041,
                0x4800,0x2100,0x8141,0x6899,0x6001,0x4900,0x6041,
                0x6859,0x0889,0x8101,0x4900,0x8141,0x4800,0x6819,
                channel?0x8081:0x8001,0x21c0,channel?0x80c1:0x8041,
                0x4800,0x2100,channel?0x6882:0x6802,0x6011,
                channel?0x68c2:0x6842,0x6013,0x4770
            ];
            const literalValues=[0x04000080,channel?0x8000:0x800,
                channel?0x040000c8:0x040000bc,0x040000a0+4*channel,0xb640,0x04000100];
            let literal=0,ok=true;
            for(let i=0;i<opcodes.length&&ok;i++){
                const p=off+2*i, ins=u16(p),expected=opcodes[i];
                if((expected&0xf800)!==0x4800){ok=ins===expected;continue;}
                if((ins&0xff00)!==expected){ok=false;continue;}
                const target=((p+4)&~3)+4*(ins&255);
                if(target<off+60||target+4>rom.length){ok=false;continue;}
                const v=u32(target);
                if(literal<literalValues.length)ok=v===literalValues[literal];
                else {
                    // Tabla tipada con los dos pares (contador, descriptor) en RAM.
                    const table=v-BASE;
                    ok=(table&3)===0&&table>=0xc0&&table+16<=rom.length;
                    if(ok)counters={address:v,count:u32(table+8*channel),active:u32(table+8*channel+4)};
                    for(let j=0;ok&&j<4;j++){
                        const slot=u32(table+4*j);
                        ok=(slot&3)===0&&slot>=0x02000000&&slot<=0x0203fffc;
                    }
                }
                literal++;
            }
            if(ok)matches.push({entry:(BASE+off)|1,channel,counters});
        }
    }
    return matches;
}
module.exports=findLoaders;
if(require.main===module){
    if(process.argv.length!==3)throw Error("Uso: node tools/find-pcm-loaders.js juego.gba");
    for(const {entry,channel} of findLoaders(fs.readFileSync(process.argv[2])))
        console.log(entry.toString(16)+" "+channel);
}
