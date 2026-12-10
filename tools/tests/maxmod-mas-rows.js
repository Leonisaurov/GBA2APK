"use strict";
const assert=require("node:assert/strict"),{compileEventModule,compileOwnedModules,prepareOwnedEventSites,copiedEventLowering}=require("../maxmod-mas-rows");
const offsets=[0x200,0x430],p=284;
for(const start of offsets){
    const bytes=Buffer.alloc(0x800),body=0x08000000+start;
    const rows=[1,0x81,0xff,60,2,3,4,5,0,1,254,9,6,7,8,0x80],tail=[0,0],end=(start+p+rows.length+tail.length+3)&~3;
    bytes[start]=4;bytes[start+3]=2;bytes.fill(255,start+76,start+276);bytes.set([0,254,1,255],start+76);
    bytes.writeUInt32LE(p,start+276);bytes.writeUInt32LE(p+rows.length,start+280);
    bytes.set(rows,start+p);bytes.set(tail,start+p+rows.length);bytes.fill(0xba,start+p+rows.length+tail.length,end);
    const owner={address:body,bytes:end-start},m=compileOwnedModules(bytes,[owner])[0];
    assert.equal(m.body,body);
    const [a,b]=m.patterns,c=a.start;
    assert.equal(a.end,b.start);assert.equal(b.end,body+p+rows.length+tail.length);
    assert.deepEqual(a.rows[0].events[0].fields,{
        control:{address:c+1,value:129},mask:{address:c+2,value:255},note:{address:c+3,value:60,kind:"pitch"},
        instrument:{address:c+4,value:2},volume:{address:c+5,value:3},effect:{address:c+6,value:4},parameter:{address:c+7,value:5}
    });
    const cut=a.rows[1].events[0];
    assert.equal(cut.mask,255);assert.equal(cut.fields.mask,undefined);
    assert.equal(cut.fields.note.kind,"cut");assert.equal(cut.fields.instrument,undefined);assert.equal(cut.next,c+15);
    assert.deepEqual(a.rows[1].events[1].fields.control,{address:c+15,value:128});
    const bankSlot=0x03001000,bankCountSlot=bankSlot+8,bankAddress=0x08000100,
        bank={source:0x080000ec,dest:0x03000300,bytes:0x28},ins={thumb:false,width:4,offset:0x0c};
    const metadata={bankSlot,bankCountSlot,bankAddress,moduleCount:1,modules:[owner]};
    const site={bankSource:bank.source,bankDest:bank.dest,offset:ins.offset,
        romAddress:bank.source+ins.offset,address:bank.dest+ins.offset,
        field:"control",pointerReg:9,delta:0,destination:2,writeback:1,condition:14};
    const lowered=prepareOwnedEventSites(bytes,[metadata],[site]);
    assert.equal(lowered.size,1);
    assert.match(copiedEventLowering(lowered,bank,ins).assignment,/R\[9\]\+=1/);
    assert.equal(copiedEventLowering(lowered,{...bank,source:bank.source+4},ins),undefined);
    assert.equal(copiedEventLowering(lowered,{...bank,source:bank.source+4,dest:bank.dest+4},
        {...ins,offset:ins.offset-4}),undefined); // same two PCs but different owner

    assert.equal(copiedEventLowering(lowered,{...bank,dest:bank.dest+4},ins),undefined);
    assert.equal(copiedEventLowering(lowered,{...bank,bytes:ins.offset},ins),undefined);
    assert.equal(copiedEventLowering(lowered,bank,{...ins,thumb:true}),undefined);
    assert.equal(prepareOwnedEventSites(bytes,[metadata,{...metadata,bankAddress:0x08000104}],[site]).size,0);
    assert.equal(compileOwnedModules(bytes,[owner,{...owner,bytes:owner.bytes-1}]).length,0);
    assert.throws(()=>compileEventModule(bytes,start,end,body),/wrong declared alignment fill/);
    for(const [index,value] of [[start+p+1,1],[start+p+9,2],[start+p+15,4],[start+276,0]]){
        const bad=Buffer.from(bytes);bad[index]=value;
        assert.equal(compileOwnedModules(bad,[owner]).length,0);
    }
    assert.equal(compileOwnedModules(bytes,[{...owner,bytes:owner.bytes-1}]).length,0);
}
console.log("PASS recovered typed MAS actions, two relocated owners, cached mask, cut/off skip, and terminal alignment only");
