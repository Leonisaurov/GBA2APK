"use strict";
const assert=require("node:assert/strict");
const {compileOwnedModules}=require("../maxmod-mas-rows");
// mmutil xm.c CONV_XM_EFFECT: nonzero 0xy → J (10); 000 is absent.
// mas.c Write_Pattern: mask 0x08 carries both bytes; mask 0x80 invokes
// the retained effect without granting new operand reads.
const J=10,head=276,table=head+4;
for(const start of [0x180,0x344]){
    const bytes=Buffer.alloc(0x900),body=0x08000000+start;
    const rowData=[
        2, // 3 rows
        0x81,0x88,J,0x47,0x82,0x88,J,0x2b,0, // initialize two channels
        0x81,0x80,0x82,0x80,0,                // only retained fields
        0x81,0x88,J,0x10,0x02,0               // A redefines; B reuses own mask
    ];
    const realEnd=start+table+rowData.length,end=(realEnd+3)&~3;
    bytes[start]=1;bytes[start+3]=1;
    bytes.fill(255,start+76,start+276);bytes[start+76]=0;
    bytes.writeUInt32LE(table,start+head);bytes.set(rowData,start+table);
    const owner={address:body,bytes:end-start};
    const inspect=(b,owners=[owner])=>compileOwnedModules(b,owners);
    const [m]=inspect(bytes),[p]=m.patterns, [setup,reuse,change]=p.rows;
    const pair=(at,arg)=>({effect:{address:at,value:J},parameter:{address:at+1,value:arg}});
    const effect=e=>Object.fromEntries(Object.entries(e.fields).filter(([k])=>k==="effect"||k==="parameter"));
    assert.deepEqual(setup.events.slice(0,2).map(effect),[pair(p.start+3,0x47),pair(p.start+7,0x2b)]);
    for(const [i,e] of reuse.events.slice(0,2).entries()){
        assert.equal(e.channel,i);assert.equal(e.mask,0x80);
        assert.deepEqual(effect(e),{}); // retain per-channel state, no data alias
        assert.equal(e.next,e.fields.mask.address+1);
    }
    assert.deepEqual(change.events.slice(0,2).map(effect),[pair(p.start+17,0x10),{}]);
    assert.equal(change.events[1].channel,1);assert.equal(change.events[1].mask,0x80);
    // A sibling channel cannot borrow a previous mask from A. A shortened
    // owner cannot leak across the last row or into the neighboring bytes.
    const noDefinition=Buffer.from(bytes);noDefinition[start+table+5]=2;
    assert.deepEqual(inspect(noDefinition),[]);
    assert.deepEqual(inspect(bytes,[{...owner,bytes:realEnd-start-1}]),[]);
    assert.deepEqual(inspect(bytes,[owner,{...owner,bytes:owner.bytes-1}]),[]);
}
console.log("PASS MAS J arpeggio operand provenance: 2 relocations, per-channel reuse, absence, bounds");
