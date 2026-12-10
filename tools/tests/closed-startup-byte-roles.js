"use strict";
const assert=require("node:assert/strict");
const {createHash}=require("node:crypto");
const {inspect}=require("../closed-startup-byte-roles");
const B=0x08000000;
const hash=rom=>createHash("sha256").update(rom).digest("hex");
function fixture({entry,thumb,pool,section}){
    const rom=Buffer.alloc(0x220,0xff);
    rom[0xb2]=0x96;
    rom.writeUInt32LE((0xea000000|((entry-8)>>>2))>>>0,0);
    rom.writeUInt32LE((0xe59f0000|pool-entry-8)>>>0,entry);
    rom.writeUInt32LE(0xe12fff10,entry+4);
    rom.writeUInt32LE(B+thumb+1,pool);
    rom.writeUInt16LE(0x2004,thumb);
    rom.writeUInt16LE(0xe7fe,thumb+2);
    // Stand in for prior, independent linker/load-image bytes. The role
    // function does not examine a pointer from the Thumb program.
    const payload=Buffer.from("2d3c4b5a88776655","hex");
    payload.copy(rom,section);
    const rootedSpans=[
        {start:B+entry,bytes:8,kind:"arm"},
        {start:B+thumb,bytes:4,kind:"thumb"},
        {start:B+pool,bytes:4,kind:"literal"}
    ];
    const dataLayout={romSha256:hash(rom),ranges:[
        {start:B+section,bytes:8,id:"independent_data",kind:"initialized-data",hexBytes:payload.toString("hex")}
    ]};
    return {rom,rootedSpans,dataLayout,copy:{start:B+section,end:B+section+8,kind:"initialized-data"}};
}
const layouts=[
    {entry:0xc0,thumb:0xe2,pool:0xdc,section:0x110},
    {entry:0xfc,thumb:0xd8,pool:0x110,section:0xc8}
];
for(const layout of layouts){
    const f=fixture(layout),{rom,rootedSpans,dataLayout,copy}=f;
    const report=inspect(rom,{rootedSpans,dataLayout});
    assert.equal(report.status,"roles-checked");
    assert.equal(report.admission,false);
    assert.equal(report.owns(copy),true);
    assert.equal(report.ownerForRange(copy),"independent_data");
    assert.equal(report.ledger.inspect("independent_data",copy.start+4,4).value,0x55667788);
    assert.equal(report.ledger.inspect("independent_data",copy.start+0x02000000,4).status,"unattested-mirror");
    for(const attempt of [
        {...copy,start:copy.start+4}, {...copy,end:copy.end-4}, {...copy,end:copy.end+4},
        {...copy,kind:"immutable-table"}, {start:rootedSpans[2].start,end:rootedSpans[2].start+4,kind:copy.kind},
        {kind:copy.kind}, {...copy,start:copy.start+0x02000000,end:copy.end+0x02000000}
    ]){
        assert.equal(report.owns(attempt),false);
        assert.equal(report.ownerForRange(attempt),null);
    }
    const bad=(reason,r=rom,s=rootedSpans,l=dataLayout)=>{
        assert.deepEqual(inspect(r,{rootedSpans:s,dataLayout:l}),{status:"indeterminate",reason,admission:false});
    };
    const cell=dataLayout.ranges[0];
    bad("image-mismatch",rom,rootedSpans,{...dataLayout,romSha256:"0".repeat(64)});
    bad("data-span-conflict",rom,rootedSpans,{...dataLayout,ranges:[{...cell,start:rootedSpans[2].start}]});
    bad("data-span-conflict",rom,rootedSpans,{...dataLayout,ranges:[{...cell,start:cell.start+2}]});
    bad("data-span-conflict",rom,rootedSpans,{...dataLayout,ranges:[cell,{...cell,id:"alternate_owner"}]});
    bad("rooted-span-conflict",rom,[...rootedSpans,{...rootedSpans[0],kind:"literal"}]);
    bad("incomplete-rooted-inventory",rom,rootedSpans.filter(x=>x.kind!=="thumb"));
    bad("data-evidence-shape",rom,rootedSpans,{...dataLayout,ranges:[{...cell,hexBytes:"bad"}]});
    bad("data-evidence-mismatch",rom,rootedSpans,{...dataLayout,ranges:[{...cell,hexBytes:"00".repeat(8)}]});
    const unknown=Buffer.from(rom);
    unknown[0x200]=0x01;
    bad("image-mismatch",unknown);
    bad("unclassified-payload",unknown,rootedSpans,{...dataLayout,romSha256:hash(unknown)});
    const half=cell.hexBytes.length/2;
    const split=inspect(rom,{rootedSpans,dataLayout:{...dataLayout,ranges:[
        {...cell,bytes:4,hexBytes:cell.hexBytes.slice(0,half)},
        {...cell,start:cell.start+4,bytes:4,id:"another_data",hexBytes:cell.hexBytes.slice(half)}
    ]}});
    assert.equal(split.status,"roles-checked");
    assert.equal(split.owns(copy),false);
    assert.equal(split.owns({...copy,end:copy.end-4}),true);
}
console.log("Closed startup byte roles: two relocations, exact detached words, 36 rejection controls");
