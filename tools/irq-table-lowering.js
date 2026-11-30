"use strict";
const candidates=require("./halfword-candidates");
const base=0x08000000,hex=n=>"0x"+(n>>>0).toString(16);
const hardware=[
    [0x004,0x0008],[0x004,0x0010],[0x004,0x0020],
    [0x102,0x0040],[0x106,0x0040],[0x10a,0x0040],[0x10e,0x0040],[0x128,0x4000],
    [0x0ba,0x4000],[0x0c6,0x4000],[0x0d2,0x4000],[0x0de,0x4000],[0x132,0x4000],[0x000,0x0000]
];
module.exports=function(rom){
    const sites=new Map(), u16=p=>rom.readUInt16LE(p);
    for(const p of candidates(rom,0xf800,0x4800,0xc0,rom.length-15)){
        const lit=u16(p),reg=(lit>>>8)&7;
        // Registro y máscara de la fuente de interrupción, en dos variantes
        // de GCC para activar/desactivar bits de los registros MMIO.
        const variant=reg===3&&u16(p+4)===0x5ac2&&u16(p+8)===0x181b&&u16(p+10)===0x885b
            ? [2,3] : reg===2&&u16(p+4)===0x5a81&&u16(p+8)===0x1812&&u16(p+10)===0x8850
            ? [1,0] : null;
        if(!variant||u16(p+2)!==0x0080||u16(p+6)!==0x04e4)continue;
        const slot=((p+4)&~3)+(lit&255)*4;
        if(slot+4>rom.length)continue;
        const table=rom.readUInt32LE(slot), off=table-base;
        if(off<0xc0||(off&3)||off+4*hardware.length>rom.length||
            !hardware.every(([r,m],i)=>u16(off+4*i)===r&&u16(off+4*i+2)===m))continue;
        for(const [where,dst,expr,col,delta] of [
            [4,variant[0],`R[${reg}]+R[0]`,0,0],
            [10,variant[1],`R[${reg}]+2`,1,2]]){
            const conditions=hardware.map((x,i)=>`a==${hex(table+4*i+delta)} ? ${hex(x[col])} : `).join("");
            sites.set(base+p+where,`{int a=${expr}; R[${dst}]=${conditions}g.ldrh(a);}`);
        }
    }
    // Registro fijo de 14 callbacks IRQ Thumb, copiado por el arranque.
    // Debe apuntar a IWRAM y dejar cerca el vector que se instalará.
    for(const p of candidates(rom,0xffff,0x210d,0xc4,rom.length-25)){
        if(![0xcb01,0xc201,0x3901,0x2900,0xdafa].every((v,i)=>u16(p+2+2*i)===v))continue;
        const rs=u16(p-4),rd=u16(p-2);
        if((rs&0xff00)!==0x4b00||(rd&0xff00)!==0x4a00||u16(p+14)!==0x6005||u16(p+16)!==0x6044)
            continue;
        const literal=(at,ins)=>{
            const off=((at+4)&~3)+(ins&255)*4;return off+4<=rom.length?rom.readUInt32LE(off):0;
        };
        const src=literal(p-4,rs), dest=literal(p-2,rd), off=src-base;
        if((src|dest)&3||off<0xc0||off+56>rom.length||dest<0x03000000||dest+56>0x03008000)continue;
        const values=Array.from({length:14},(_,i)=>rom.readUInt32LE(off+4*i));
        if(values.some(v=>(v&1)===0||v<base+0xc0||v-base+1>=rom.length))continue;
        const conditions=values.map((value,i)=>`R[3]==${hex(src+4*i)}&&R[2]==${hex(dest+4*i)} ? ${hex(value)} : `).join("");
        sites.set(base+p+2,`R[0]=${conditions}g.rw(R[3]); R[3]+=4;`);
    }
    return sites;
};
