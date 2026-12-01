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

// Discover registrations without authorizing the indirect call. The writer
// and the bounded call-site arguments must agree with the same RAM table.
module.exports.collectRegistrations=function(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fit=(p,n)=>p>=0xc0&&p+n<=rom.length,
        result=[],setters=new Map(),veneers=new Map();
    const signed=(n,b)=>(n<<(32-b))>>(32-b);
    const branch=(p,v)=>p+4+2*signed(v&255,8);
    for(const p of candidates(rom,0xffff,0x0002,0xc2,rom.length-3)){
        const entry=p-2,head=h(entry),store=entry+0x92,tail=entry+0xa4;
        if(!fit(entry,0xde)||(head&0xff00)!==0x4b00||h(entry+4)!==0x6858||h(entry+6)!==0xb510||
            h(entry+8)!==0x2800||h(entry+12)!==0x4290||
            ![0x240e,0x00e4,0x1918,0x5119,0x191b,0x605a,0xbc10,0xbc02,0x4708]
                .every((v,i)=>h(store+2*i)===v))continue;
        const at=((entry+4)&~3)+4*(head&255),table=fit(at,4)?w(at):0;
        if((table&3)||table<0x03000000||table+16*8>0x03007ffc||at<entry+0xde)continue;
        // Slot zero can go straight to the store with an already selected
        // slot; all other comparisons must select the corresponding slot.
        const setSlot=(q,i)=>{
            if(!fit(q,4)||q<tail||q+4>at||h(q)!==(0x2400|i))return false;
            const b=h(q+2);
            return (b&0xf800)===0xe000&&q+6+2*signed(b&2047,11)===store+2;
        };
        const beq=(q)=>((h(q)&0xff00)===0xd000)?branch(q,h(q)):-1;
        const zero=beq(entry+10);
        if(!fit(zero,6)||zero<tail||zero+6>at||h(zero)!==0x0018||h(zero+2)!==0x2400||
           (h(zero+4)&0xf800)!==0xe000||zero+8+2*signed(h(zero+4)&2047,11)!==store+6||
           !(beq(entry+14)===zero||setSlot(beq(entry+14),0)))continue;
        let valid=true;
        for(let i=1;i<14;i++){
            const q=entry+16+10*(i-1),target=beq(q+4);
            if(h(q)!==0x6858+i*128||h(q+2)!==0x2800||
                (h(q+6)!==0x4290&&h(q+6)!==0x4282)||target!==beq(q+8)||!setSlot(target,i)){valid=false;break;}
        }
        if(!valid)continue;
        setters.set(entry,{setter:base+entry+1,table,slots:15});
        if(setters.size>32)return [];
    }
    if(!setters.size)return result;
    for(let p=0xc0;fit(p,12);p+=4){
        if(w(p)!==0xe59fc000||w(p+4)!==0xe12fff1c)continue;
        const t=w(p+8);
        if((t&1)&&setters.has(t-base-1))veneers.set(p,setters.get(t-base-1));
        if(veneers.size>128)return [];
    }
    for(let p=0xc8;fit(p,4);p+=4){
        const op=w(p);
        if(op>>>24!==0xeb)continue;
        const known=veneers.get(p+8+4*signed(op&0xffffff,24));
        if(!known)continue;
        for(const [m,l] of [[p-8,p-4],[p-4,p-8]]){
            const maskOp=w(m),ptrOp=w(l);
            if(((maskOp&0xffffff00)>>>0)!==0xe3a00000||
                ((ptrOp&0xff7ff000)>>>0)!==0xe51f1000)continue;
            const mask=maskOp&255,at=l+8+((ptrOp&0x800000)?1:-1)*(ptrOp&4095);
            if(!mask||(at&3)||!fit(at,4)||at>=p-8&&at<=p)continue;
            const target=w(at),start=(target&~1)-base;
            if(!fit(start,target&1?2:4)||(!(target&1)&&(start&3)))continue;
            result.push({...known,mask,target,call:base+p});
            if(result.length>128)return [];
        }
    }
    return result;
};
