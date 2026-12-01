"use strict";
const assert=require("node:assert/strict");
const {prepare}=require("../thumb-phase-chain");
const {emit}=require("../thumb-callback-catalog");
const fs=require("node:fs"),path=require("node:path");
const B=0x08000000;
function fixture(shift){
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
