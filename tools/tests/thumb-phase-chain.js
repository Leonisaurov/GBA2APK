"use strict";
const assert=require("node:assert/strict");
const {prepare}=require("../thumb-phase-chain");
const {emit}=require("../thumb-callback-catalog");
const fs=require("node:fs"),path=require("node:path");
const B=0x08000000;
function fixture(shift,seven=false){
    const rom=Buffer.alloc(0x3000+shift,0xee);
    const p=0x300+shift,bank=0x1800+shift,root=0x02001200;
    const owner=0x800+shift,veneer=0xa00+shift,tail=veneer+4,initializer=0xb00+shift,
        selector=0xc00+shift,start=0xd00+shift,wait=0xe00+shift,field=40,off=field<<5;
    const words=(at,...values)=>values.forEach((op,i)=>rom.writeUInt16LE(op,at+i*2));
    const word=(at,val)=>rom.writeUInt32LE(val,at);
    const bl=(at,d)=>{
        const delta=d-at-4;
        words(at,0xf000|((delta>>12)&2047),0xf800|((delta>>1)&2047));
    };
    const wrap=(at,table)=>{
        words(at-36,0xb500,0x1c01,0x2000|(field-2),0x5e0a,0x00d0,0x1880,0x0080,0x4a03,0x1880,0x4a03);
        bl(at-16,owner); words(at-12,0xbc01,0x4700);word(at-8,root);word(at-4,B+at+1);
        words(at,0xb510,0x4b06,0x2400|field,0x5f0a,0x0092,0x18d2,0x6812);
        bl(at+14,veneer);words(at+18,0x0600,0x0e00,0xbc10,0xbc02,0x4708);word(at+28,B+table);
    };
    wrap(p,bank);
    words(owner,0xb570,0x1c04,0x1c0d,0x1c16);
    for(const offset of [8,16,22,36])bl(owner+offset,selector);
    words(owner+12,0x1c20,0x1c29);words(owner+20,0x1c20);
    words(owner+26,0x0600,0x2800,0xd004,0x1c20,0x1c29);
    words(owner+40,0xe00a,0x7860,0x07c0,0x2800,0xd106,0x1c20,0x1c29);
    bl(owner+54,tail);words(owner+58,0x0600,0x2800,0xd1f8);
    words(veneer,0x4710);words(tail,0x4730);
    words(initializer,0x7803,0x2203,0x4252,0x401a,0x2341,0x425b,0x401a,0x237f,0x401a,0x7002,
        0x22ff,0x7702,0x2000,0x8008|off,0x4770);
    words(selector,0xb510,0xb082,0x0600,0x0e04);words(start,0xb510,0x1c03,0x0612,0x0e14);
    words(wait,0xb530,0x1c04,0x1c0d);
    if(seven){
        const other=p+68,a=other+32,b=a+20,c=b+44,delay=c+60,step=delay+32,left=step+76,right=left+48,end=right+48;
        const rng=0xf00+shift,copy=0x1000+shift,directions=0x1100+shift,storeR4=0x8020|off,
            storeR5=0x8028|off,storeR6=0x8030|off;
        const ret=(at,mask)=>words(at,0xbc00|mask,0xbc02,0x4708);
        const lit=(at,reg,cell,value)=>{
            words(at,0x4800|reg<<8|(cell-((at+4)&~3))/4);word(cell,value);
        };
        wrap(other,bank+28);
        const one=[a,b,c,delay,step,left,end],two=[a,b,c,delay,step,right,end];
        for(const [j,row] of [one,two].entries())row.forEach((x,i)=>word(bank+28*j+4*i,B+x+1));
        word(bank+56,0x03010200); // four original synthetic direction bytes
        words(a,0xb510,0x1c0c);bl(a+4,initializer);words(a+8,0x2001,storeR4);ret(a+12,16);words(a+18,0);
        words(b,0xb530,0x1c04,0x1c0d,0x7e20,0x0700,0x0f00);bl(b+12,selector);
        words(b+16,0x1c02,0x0612,0x0e12,0x1c20,0x1c29);bl(b+26,start);
        words(b+30,0x2002,storeR5,0x2001);ret(b+36,48);words(b+42,0);
        words(c,0xb570,0x1c0e);bl(c+4,wait);
        words(c+8,0x0600,0x2800,0xd012);lit(c+14,5,c+48,B+directions);bl(c+16,rng);
        words(c+20,0x2403,0x1c21,0x4001,0x0049,0x1949,0x2000,0x5e09,0x1c30);
        bl(c+36,selector);words(c+40,storeR6|4,0x2001,0xe003,0);
        words(c+52,0x2000);ret(c+54,112);
        words(delay,0xb510,0x1c0c,0x1c20);bl(delay+6,rng);
        words(delay+10,0x0600,0x2800,0xd101,0x2000,0xe002,0x2004,storeR4,0x2001);ret(delay+26,16);
        words(step,0xb570,0xb081,0x1c05,0x1c0e);lit(step+8,1,step+72,B+bank+56);
        words(step+10,0x4668,0x2204);bl(step+14,copy);bl(step+18,rng);
        words(step+22,0x2103,0x4001,0x466a,0x1850,0x7804,0x1c28,0x1c21);
        bl(step+36,selector);words(step+40,0x2005,storeR6,0x1c28,0x1c21);bl(step+48,wait);
        words(step+52,0x0600,0x2800,0xd001,0x2001,storeR6,0x2001,0xb001);ret(step+66,112);
        for(const [i,f] of [left,right].entries()){
            words(f,0xb530,0x1c04,0x1c0d,0x7e20,0x0900);bl(f+10,i?wait:selector);
            words(f+14,0x1c02,0x0612,0x0e12,0x1c20,0x1c29);bl(f+24,start);
            words(f+28,0x7820,0x2102,0x4308,0x7020,0x2006,storeR5,0x2001);ret(f+42,48);
        }
        words(end,0xb530,0x1c04,0x1c0d);bl(end+6,wait);
        words(end+10,0x0600,0x2800,0xd006,0x7820,0x2103,0x4249,0x4001,0x7021,0x2001,storeR5,0x2000);
        ret(end+32,48);words(end+38,0); // aligned end-of-function cell
        // The unaligned short path copies exactly four original byte
        // lanes; the wider branch need not participate in this proof.
        words(copy,0xb530,0x1c05,0x1c2c,0x1c0b,0x2a0f,0xd919);
        words(copy+64,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c01,0x7818,0x7020,0x3301,0x3401,
            0x3a01,0x428a,0xd1f8,0x1c28,0xbd30);
        return {rom,p,other,bank,one,two,a,b,c,delay,step,left,right,end,copy,initializer,owner};
    }
    const a=p+32,b=a+44,c=b+32,neighbor=c+52;
    words(a,0xb530,0x1c04,0x1c0d);bl(a+6,initializer);words(a+10,0x7e20,0x0700,0x0f00);
    bl(a+16,selector);words(a+20,0x1c02,0x0612,0x0e12,0x1c20,0x1c29);bl(a+30,start);
    words(a+34,0x2001,0x8028|off,0xbc30,0xbc02,0x4708);
    words(b,0xb510,0x1c0c);bl(b+4,wait);
    words(b+8,0x0600,0x2800,0xd101,0x2000,0xe002,0x2002,0x8020|off,0x2001,0xbc10,0xbc02,0x4708,0);
    words(c,0x7802,0x2103,0x4249,0x4011,0x7001,0x2000,0x4770,0);
    wrap(neighbor,bank+12);
    word(bank,B+a+1);word(bank+4,B+b+1);word(bank+8,B+c+1);word(bank+12,B+neighbor+33);
    return {rom,bank,p,a,b,c,veneer,initializer,owner,neighbor};
}
let negatives=0;
for(const shift of [0,0x14c]){
    const {rom,bank,p,a,b,c,veneer,initializer,owner,neighbor}=fixture(shift);
    const result=prepare(rom),rows=[a,b,c].map(t=>B+t+1);
    assert.deepEqual([...result.banks],[[B+bank,rows]]);
    assert.deepEqual([...result.sites],[[B+p+12,{base:B+bank,reg:2,address:2}]]);
    assert.deepEqual([...result.targets],rows);
    if(process.argv[2]){
        const target=path.join(process.argv[2],String(shift));
        fs.mkdirSync(target);
        emit(target,[],null,null,result.banks);
        fs.writeFileSync(path.join(target,"expected.txt"),[B+bank,...rows].join(" ")+"\n");
    }
    for(const address of [p-32,p-22,p-16,p-4,p+4,p+10,p+12,p+14,p+28,a+6,a+34,a+36,b+4,b+12,
        b+18,b+20,c+8,c+12,veneer,initializer+24,initializer+26,owner+30,owner+48,owner+50,owner+62,neighbor+28,bank,bank+4,bank+8]){
        const mut=Buffer.from(rom);
        mut.writeUInt16LE(mut.readUInt16LE(address)^1,address);
        const rejected=prepare(mut);
        assert.deepEqual([rejected.banks.size,rejected.sites.size,rejected.targets.size],[0,0,0],address.toString(16));
        negatives++;
    }
}
console.log(`thumb phase chain: 2 accepted relocations, ${negatives} proof mutations rejected`);
for(const shift of [0x200,0x534]){
    const x=fixture(shift,true),p=prepare(x.rom),rows=[x.one,x.two].map(r=>r.map(a=>B+a+1));
    assert.deepEqual([...p.banks],[[B+x.bank,rows[0]],[B+x.bank+28,rows[1]]]);
    assert.deepEqual([...p.sites], [x.p,x.other].map((a,i)=>[B+a+12,
        {base:B+x.bank+28*i,reg:2,address:2,provedPhase:true,baseRegister:3}]));
    assert.equal(p.targets.size,8);
    for(const q of [x.p+4,x.p+14,x.other-4,x.other+14,x.other+28,x.bank+16,x.bank+28,x.bank+52,
        x.initializer+26,x.a+8,x.b+32,x.c+40,x.delay+24,x.step+8,x.step+12,x.step+42,x.step+60,
        x.left+38,x.right+38,x.end+30,x.copy+76,x.owner+54]){
        const mut=Buffer.from(x.rom);mut.writeUInt16LE(mut.readUInt16LE(q)^1,q);
        assert.equal(prepare(mut).banks.size,0,"false paired phase proof at synthetic "+q);
    }
    const outside=Buffer.from(x.rom);outside.writeUInt32LE(0x06000000,x.bank+60);
    assert.deepEqual([...prepare(outside).sites],[...p.sites]);
}
console.log("paired seven-state phase chain: 2 relocated tables, 44 independent rejects");
