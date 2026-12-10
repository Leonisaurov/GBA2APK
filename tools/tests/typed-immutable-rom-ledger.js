"use strict";

const assert=require("node:assert/strict");
const {buildLedger}=require("../typed-immutable-rom-ledger");
const BASE=0x08000000,W=0x02000000;
for(const {offset,aliases,widths} of [
    {offset:0x184,aliases:[1,2],widths:[4,2,1,1]},
    {offset:0x7bc,aliases:[2],widths:[1,1,2,4]}
]){
    const rom=Buffer.alloc(0x800),start=BASE+offset;
    for(let i=0;i<8;i++)rom[offset+i]=0xa0+i*11;
    const cell=(address,width)=>({address,width,value:rom.readUIntLE((address-BASE)%W,width)});
    const mk=(id,owner,type,base,sizes,declared=[],bank=0)=>{
        let a=base+W*bank;
        const cells=sizes.map(w=>{const row=cell(a,w);a+=w;return row;});
        return {id,owner,type,start:base,bytes:a-W*bank-base,aliases:declared,cells};
    };
    const type="immutable-table",one=mk("one","external-table-owner",type,start,widths,aliases,aliases[0]);
    const two=mk("two",one.owner,type,start+2,[2,4],aliases);
    function build(c=[one,two],p=[]){return buildLedger(rom,{claims:c,protectedSpans:p});}
    let ledger=build();
    assert.equal(ledger.admission,false);
    assert.equal(ledger.claimCount,2);
    assert.equal(ledger.conflictedBytes,0);
    for(const bank of [0,...aliases])for(const width of [1,2,4]){
        assert.deepEqual(ledger.inspect("one",start+bank*W+4,width),
            {status:"consistent",owner:one.owner,type,address:start+4,value:rom.readUIntLE(offset+4,width)});
    }
    if(!aliases.includes(1))assert.equal(ledger.inspect("one",start+W,4).status,"unattested-mirror");
    assert.equal(ledger.inspect("one",start+8,4).status,"outside-owner");
    assert.equal(ledger.inspect("two",start,4).status,"outside-owner");
    assert.equal(ledger.inspect("one",start+1,4).status,"read-shape");
    assert.equal(ledger.inspect("one",0x0d000000,1).status,"read-location");
    assert.equal(ledger.inspect("ghost",start,4).status,"unknown-owner");

    for(const conflict of [
        mk("other","unrelated-owner",type,start+1,[1],aliases,2),
        mk("other",one.owner,"immutable-descriptor",start+1,[1],aliases,2),
    ]){
        ledger=build([one,two,conflict]);
        assert.equal(ledger.conflictedBytes,1);
        for(const bank of [0,...aliases])assert.equal(ledger.inspect("one",start+W*bank,4).status,"physical-conflict");
        assert.equal(ledger.inspect("one",start,1).status,"consistent");
        assert.equal(ledger.inspect("one",start+2,2).status,"consistent");
        assert.equal(ledger.inspect("other",start+1,1).status,"physical-conflict");
    }
    ledger=build([one],[{start:start+2*W+5,bytes:1}]);
    assert.equal(ledger.conflictedBytes,1);
    assert.equal(ledger.inspect("one",start+4,4).status,"physical-conflict");
    assert.equal(ledger.inspect("one",start,4).status,"consistent");

    for(const [patch,reason] of [
        [{cells:one.cells.slice(1)},/incomplete/],
        [{bytes:one.bytes+1},/incomplete/],
        [{cells:one.cells.map((c,i)=>i?c:{...c,value:(c.value^1)>>>0})},/original bytes/],
        [{cells:one.cells.map((c,i)=>i?c:{...c,address:0x0d000000})},/location/],
        [{cells:one.cells.map((c,i)=>i?c:{...c,address:c.address+8})},/location/],
        [{aliases:[]},/location/],
        [{aliases:[2,2]},/explicit/],
        [{aliases:[0]},/explicit/],
        [{type:"not-immutable"},/typed/],
        [{start:start+W},/interval/],
        [{start:BASE+0x80},/interval/],
        [{bytes:W},/interval/]
    ])assert.throws(()=>build([{...one,...patch}]),reason);
    assert.throws(()=>build([one,one]),/typed/);
    assert.throws(()=>build([one],[{start:0x0d000000,bytes:4}]),/protected/);
    assert.throws(()=>build([one],[{start:0x09fffffe,bytes:4}]),/protected/);
}
// Exercise actual lower-WS2 endpoint + upper blocked area, not a low-offset mirror.
{
    const rom=Buffer.alloc(0x01000004);
    const start=0x08fffffc;
    const cells=[{address:0x0cfffffc,width:4,value:0},{address:0x09000000,width:4,value:0}];
    const one={id:"at-edge",owner:"boundary",type:"immutable-copy-source",start,bytes:8,aliases:[2],cells};
    const ledger=buildLedger(rom,{claims:[one]});
    assert.equal(ledger.inspect(one.id,0x0cfffffc,4).status,"consistent");
    assert.equal(ledger.inspect(one.id,0x0d000000,4).status,"read-location");
    assert.equal(ledger.inspect(one.id,0x09000000,4).status,"consistent");
}
console.log("PASS typed ROM ledger: two independent layouts, mixed-width lane conflicts, declared mirrors, EEPROM, complete provenance witnesses and protective exclusions");
