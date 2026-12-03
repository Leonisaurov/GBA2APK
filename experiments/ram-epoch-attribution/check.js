"use strict";
const a=require("node:assert/strict"),fs=require("node:fs"),{attribute}=require("./audit");
const {proveArmStartupBanks}=require("../../tools/crt-resource-audit");
const contents=process.argv.slice(2).map(p=>fs.readFileSync(p));
a.equal(contents.length,2);
const base=0x08000000;
for(const [i,rom] of contents.entries()){
    const baseline=attribute(rom);
    a.equal(baseline.reject,null);
    a.deepEqual(baseline.proofs.map(p=>p.image.tag),[0x03002001,0x03002001-i]);
    a.deepEqual(baseline.proofs.map(p=>[p.installer.width,p.installer.count]),[[4,8],[2,16]]);
    a.notEqual(baseline.proofs[0].identity,baseline.proofs[1].identity);
    a.equal(proveArmStartupBanks(rom).length,0);
    const change=(pc,word)=>{
        const copy=Buffer.from(rom);copy.writeUInt32LE(word>>>0,pc-base);
        return attribute(copy);
    };
    const {installer}=baseline.proofs[1];
    a.deepEqual(change(installer.call-8,0xe1a00000).proofs,[]);
    const bypass=installer.site-16;
    const jump=0xea000000|(((installer.site+4-bypass-8)>>2)&0xffffff);
    a.deepEqual(change(bypass,jump).reject,{reason:"unexpected-control-or-effect",pc:bypass});
    a.equal(change(installer.pools[4],baseline.proofs[1].image.tag^1).reject.reason,"unclosed-donor-or-mode");
    a.equal(change(installer.pools[3],0x80000000).reject.reason,"installer-operands");
    a.deepEqual(change(installer.pools[3],0x82000010).proofs,[]); // repeat not admitted
    // An unrelated decoy export with the opposite tag must not affect either
    // graph; it is outside the executable corridor.
    const decoy=Buffer.alloc(rom.length+16);
    rom.copy(decoy);
    decoy.writeUInt32LE(0xe59f0000,rom.length);
    decoy.writeUInt32LE(0xe12fff10,rom.length+4);
    decoy.writeUInt32LE((baseline.proofs[1].image.tag^1)>>>0,rom.length+8);
    a.deepEqual(attribute(decoy),baseline);
    console.log("PASS",i?"Thumb→ARM":"Thumb→Thumb",baseline.proofs.map(({installer,image})=>
        `${installer.site.toString(16)}→${image.tag.toString(16)}`).join(" "),
        "decoy/bypass/mode/count/repeat/product-veto");
}
