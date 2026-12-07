"use strict";

const assert=require("node:assert/strict"),{prove}=require("../aot-fragmented-wram-install");
const ROM=0x08000000;
function fixture(layout){
    const rom=Buffer.alloc(0x600),base=layout?0x02003900:0x03000200,
        mirror=base+(layout?0x1c0000:0x38000),run=layout?mirror:base;
    const o1=ROM+(layout?0x450:0x340),o2=ROM+(layout?0x370:0x4c0);
    const put=(address,n)=>rom.writeUInt16LE(n,address-ROM);
    // The pair is adjacent in RAM, NOT in its two independently owned
    // source intervals. Layout B also exercises signed BL decode.
    put(o1,0x46c0);put(o1+2,layout?0xf7ff:0xf000);
    put(o2,layout?0xfffd:0xf800);put(o2+2,0xe7fe);
    const pc=ROM+(layout?0x180:0xc0), ids=[0,8,0x16,0x20,0x30,0x42].map(x=>pc+x);
    const [root,a,b,c,d,at]=ids;
    const copy=(site,lane)=>({
        kind:"copy",provenance:"attested-rom-to-wram-transfer",site,bytes:4,
        destination:(lane?mirror:base)+4*lane,source:lane?o2:o1,owner:lane?"suffix":"prefix"
    });
    const block=(start,edges,effects=[])=>({start,end:start+8,edges,effects});
    const cfg={
        complete:true,roots:[root],
        owners:[
            {id:"prefix",source:o1,bytes:4,provenance:"attested-immutable-rom-owner"},
            {id:"suffix",source:o2,bytes:4,provenance:"attested-immutable-rom-owner"}
        ],
        blocks:[
            block(root,[a,b]),
            block(a,[c],[copy(a+2,0)]),
            block(b,[d],[copy(b+2,1)]),
            block(c,[at],[copy(c+4,1)]),
            block(d,[at],[copy(d+2,0)]),
            {...block(at,[]),launch:{key:run|1,provenance:"attested-decoded-thumb-launch"}}
        ]
    };
    return {rom,cfg,base,mirror,run,o1,o2,at,req:{
        at,destination:base,bytes:8,launchKey:run|1,thumbBl:[{address:run+2,target:(run+(layout?0:6))|1}]
    }};
}
for(const layout of [0,1]){
    const {rom,cfg,req,base,run,o1,o2}=fixture(layout),r=prove(rom,cfg,req);
    assert.equal(r.status,"composed-image-at-attested-launch",JSON.stringify(r));
    assert.equal(r.admission,false);
    assert.deepEqual(r.intervals.map(x=>[x.destination,x.source,x.bytes]),[[base,o1,4],[base+4,o2,4]]);
    assert.deepEqual(r.pairs,[{address:run+2,target:(run+(layout?0:6))|1,link:(run+6)|1,sourceHalves:[o1+2,o2]}]);
    assert.equal(r.reachableBlocks,6);
    assert.equal(r.imageReceipts,4);
}
// Polling one exact, attested cycle neither manufactures facts nor loses
// an unchanged complete image on an already initialized incoming path.
{
    const {rom,cfg,req}=fixture(0);
    const loop=cfg.blocks[3];
    loop.edges.push(loop.start);
    assert.equal(prove(rom,cfg,req).status,"composed-image-at-attested-launch");
}
const mutations=[
    ["unattested-or-unbounded-graph",({cfg})=>{cfg.complete=false;}],
    ["incomplete-image-at-launch",({cfg})=>{cfg.blocks[3].effects=[];cfg.blocks[4].effects=[];}],
    ["incomplete-image-at-launch",({cfg,at})=>{cfg.blocks[1].edges=[at];}],
    ["incomplete-image-at-launch",({cfg,mirror})=>cfg.blocks[3].effects.push({
        kind:"write",site:cfg.blocks[3].start+6,destination:mirror+3,bytes:1
    })],
    ["incomplete-image-at-launch",({cfg})=>cfg.blocks[3].effects.push({
        kind:"unknown-wram-write",site:cfg.blocks[3].start+6
    })],
    ["incomplete-image-at-launch",({rom,cfg,o2})=>{
        rom.copy(rom,o2+16-ROM,o2-ROM,o2+4-ROM);
        cfg.owners.push({...cfg.owners[1],source:o2+16,id:"sibling"});
        Object.assign(cfg.blocks[3].effects[0],{source:o2+16,owner:"sibling"});
    }],
    ["ambiguous-source-owner",({cfg,o1})=>{cfg.owners[1].source=o1+2;}],
    ["unattested-copy",({cfg})=>{delete cfg.blocks[3].effects[0].provenance;}],
    ["unattested-launch",({cfg})=>{delete cfg.blocks[5].launch;}],
    ["image-shape",({req})=>{req.launchKey^=1;}],
    ["bl-target",({req})=>{req.thumbBl[0].target+=2;}],
    ["bl-halfword",({rom,o2})=>{rom.writeUInt16LE(0x46c0,o2-ROM);}],
    ["bl-shape",({req,run})=>{req.thumbBl[0].address=run+5;}],
    ["overlapping-block-or-open-edge",({cfg})=>{cfg.blocks[0].edges.push(cfg.blocks[1].start+2);}],
    ["incomplete-image-at-launch",({cfg})=>{cfg.roots.push(cfg.blocks[4].start);}],
    ["incomplete-image-at-launch",({cfg})=>{for(const b of [cfg.blocks[2],cfg.blocks[3]])b.effects[0].bytes=3;}],
    ["effect-range",({cfg})=>{cfg.blocks[2].effects[0].destination=0x03007ffd;}],
    ["not-fragmented",({rom,cfg,base,o1,o2})=>{
        const joined=ROM+0x500;
        rom.copy(rom,joined-ROM,o1-ROM,o1+4-ROM);rom.copy(rom,joined+4-ROM,o2-ROM,o2+4-ROM);
        cfg.owners=[{...cfg.owners[0],source:joined,bytes:8}];
        for(const i of [1,2])Object.assign(cfg.blocks[i].effects[0],{source:joined,owner:"prefix",destination:base,bytes:8});
        cfg.blocks[3].effects=[];cfg.blocks[4].effects=[];
    }]
];
for(const [want,mutate] of mutations)for(const layout of [0,1]){
    const f=fixture(layout);
    mutate(f);
    const r=prove(f.rom,f.cfg,f.req);
    assert.equal(r.status,"indeterminate",JSON.stringify(r));
    assert.equal(r.reason,want);
    assert.equal(r.admission,false);
}
console.log("Fragmented WRAM diagnostic: two independently laid-out split BLs, reordered installers and mirror normalization; 36 refusal cases");
