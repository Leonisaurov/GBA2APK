"use strict";
const assert=require("node:assert/strict"),{prove}=require("../thumb-list-widget-publication");
const {inspectConsumer}=require("../thumb-list-widget-consumer");
const {inspectTraversal}=require("../thumb-list-widget-traversal");
const {inspectLocalChain,describeFreshListPath}=require("../thumb-list-widget-local-chain");
const GBA=0x08000000;
for(const [s,a,link,table] of [[0x224,0x420,0x610,0x830],[0x376,0x540,0x802,0xa40],[0x4a0,0x640,0x850,0xb00]]){
    const rom=Buffer.alloc(0x1800);
    const seq=(p,...ops)=>ops.forEach((v,i)=>rom.writeUInt16LE(v,p+i*2));
    const w=(p,v)=>rom.writeUInt32LE(v,p);
    const pool=((s+10)&~3)+128,leaf=table+0x100,type=table+0x70;
    const bl=(p,t)=>{const d=(t-p-4)>>1;seq(p,0xf000|((d>>11)&2047),0xf800|(d&2047));};
    seq(s-12,0xb5f8,0x2600,0x0004,0x6086,0x6040,0x6000,0x2008);
    bl(s+2,a);seq(s+6,0x4f20,0x003b,0x3334,0x6046,0x6003,0x0005,0x200c);
    bl(s+20,a);seq(s+24,0x0021,0x6085);bl(s+28,link);
    seq(s+32,0x68a3,0x3301,0x60a3);
    w(pool,GBA+table-0x34);w(table-4,GBA+type);w(type+4,GBA+type+0x20);
    for(let i=0;i<9;i++){w(table+4*i,GBA+leaf+4*i+1);seq(leaf+4*i,0x2000|(i===6?1:0),0x4770);}
    seq(a,0xb510,0x1e04,0xd100,0x3401,0x0020);bl(a+10,a+0x80);
    seq(a+14,0x2800,0xd002,0xbc10,0xbc02,0x4708);
    seq(link,0x684b,0x6001,0x6043,0x6018,0x6048,0x4770);
    const result={addressPoint:GBA+table,slot24:GBA+leaf+25,nodePayloadOffset:8};
    assert.deepEqual(prove(rom,s),result);
    const entry=table+0x210,veneer=table+0x262;
    const n=(s===0x376?6:4),target=(n===6?2:3);
    // Node payload -> typed address point -> method slot; ABI receiver in r0.
    seq(entry,0x6880|(n<<3),0x6801,0x6980|(1<<3)|target);
    bl(entry+6,veneer);seq(veneer,0x4700|(target<<3));
    assert.deepEqual(inspectConsumer(rom,s,entry,entry+10,n),{
        producer:s,start:entry,nodeRegister:n,loads:[entry,entry+2,entry+4],call:entry+6,veneer,...result
    });
    assert.equal(inspectConsumer(rom,s,entry,entry+10,n^1),null);
    assert.equal(inspectConsumer(rom,s,entry,entry+12,n),null);
    for(const [p,v] of [[entry,0x68c0|(n<<3)],[entry,0x6080|(n<<3)],
        [entry+2,0x6841],[entry+4,0x6948|target],[entry+4,0x6988],
        [entry+2,0xe000],[entry+2,0xd000],[entry+6,0xe000],[entry+8,0x4770],
        [veneer,0x4700|((target^1)<<3)],[veneer,0x4780|(target<<3)]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(v,p);
        assert.equal(inspectConsumer(bad,s,entry,entry+10,n),null,`consumer mutation 0x${p.toString(16)}`);
    }
    const relocated=table+0x280;
    seq(relocated,0x0007|(n<<3),0x68b8,0x6801,0x6988|target);
    bl(relocated+8,veneer);
    assert.equal(inspectConsumer(rom,s,relocated,relocated+12,n)?.slot24,result.slot24);
    const walk=table+0x300,end=walk+22,exit=end+4,owner=7;
    const branch=p=>0xd000|((exit-p-4)>>1);
    seq(walk,0x683e,0x2e00,branch(walk+4),0x6830|n,0x2800|(n<<8),branch(walk+10));
    const body=walk+12;
    seq(body,0x6880|(n<<3),0x6801,0x6988|target);
    bl(body+6,veneer);
    const direct=inspectTraversal(rom,s,walk+6,body,end,6);
    assert.equal(direct?.steps.length,n===6?undefined:1);
    const traversal=inspectTraversal(rom,s,walk,body,end,owner);
    assert.deepEqual(traversal?.steps,[{load:walk,guard:walk+4,source:7,node:6,nullExit:exit},
        {load:walk+6,guard:walk+10,source:6,node:n,nullExit:exit}]);
    for(const [at,op] of [[walk,0x687e],[walk,0x683f],[walk+2,0x2e01],
        [walk+4,0xd100|(branch(walk+4)&255)],[walk+4,0xd000],
        [walk+6,0x6838|n],[walk+8,0x2801|(n<<8)],
        [walk+10,branch(walk+10)+1],[body,0x6880|((n^1)<<3)]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(op,at);
        assert.equal(inspectTraversal(bad,s,walk,body,end,owner),null);
    }
    const local=s+38, localEntry=local+6, localEnd=localEntry+10;
    seq(local,0x6826,0x2e00,0xd006);
    seq(localEntry,0x68b0,0x6801,0x6988|target);
    bl(localEntry+6,veneer);
    const chain=inspectLocalChain(rom,s,localEntry,localEnd);
    assert.equal(chain?.ownerDefinition,s-8);
    assert.equal(chain?.lastPublicationStore,s+36);
    assert.equal(chain?.traversal.consumer.slot24,result.slot24);
    for(const [at,op] of [[s-8,0x0005],[s+36,0x60ab],[local,0x682e],
        [local+2,0x2e01],[local+4,0xd106],[localEntry,0x68b8]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(op,at);
        assert.equal(inspectLocalChain(bad,s,localEntry,localEnd),null);
    }
    assert.equal(inspectLocalChain(rom,s,localEntry+2,localEnd),null);
    const premises=["live-writable-disjoint-owner-widget-node","allocator-returns-and-preserves-state",
        "execution-enters-through-producer"];
    assert.deepEqual(describeFreshListPath(rom,s,localEntry,localEnd),{
        producerEntry:s-12,ownerRegister:4,headLoad:local,
        path:{kind:"local-widget",call:localEntry+6,slot24:result.slot24},requires:premises
    });
    // The very same producer, observed through a structural two-hop
    // traversal, returns to the sentinel. The null check is not a type
    // guard; +8 now loads the owner's count rather than a widget pointer.
    const secondEntry=local+12,secondEnd=secondEntry+10,secondExit=secondEnd+4;
    const jb=p=>0xd000|((secondExit-p-4)>>1);
    seq(local,0x6826,0x2e00,jb(local+4),0x6835,0x2d00,jb(local+10));
    seq(secondEntry,0x68a8,0x6801,0x6988|target);
    bl(secondEntry+6,veneer);
    assert.equal(inspectLocalChain(rom,s,secondEntry,secondEnd)?.traversal.steps.length,2);
    assert.deepEqual(describeFreshListPath(rom,s,secondEntry,secondEnd),{
        producerEntry:s-12,ownerRegister:4,headLoad:local,
        path:{kind:"owner-sentinel",guard:local+10,payloadLoad:secondEntry},requires:premises
    });
    for(const [at,op] of [[s-4,0x6046],[s-2,0x6006],[s+26,0x60c5],
        [link,0x680b],[link+2,0x6041],[link+6,0x6058],[link+8,0x604b],
        [local+6,0x6875],[local+10,0xd100|(jb(local+10)&255)]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(op,at);
        assert.equal(describeFreshListPath(bad,s,secondEntry,secondEnd),null);
    }

    for(const [p,v] of [[s,0x200c],[s-10,0x2601],[s+6,0x4e20],[s+12,0x6045],[s+14,0x6007],
        [s+16,0x0006],[s+18,0x2008],[s+24,0x0020],[s+26,0x6045],[s+30,0xf800],
        [s+34,0x3302],[a+20,0xbc04],[link+8,0x6088],[table-8,1],[table+24,0],[leaf+24,0x2000]]){
        const bad=Buffer.from(rom);bad.writeUInt16LE(v,p);
        assert.equal(inspectConsumer(bad,s,entry,entry+10,n),null);
        assert.equal(prove(bad,s),null,`mutation 0x${p.toString(16)}`);
    }
}
console.log("PASS widget publication: 3 relocated producers, 6 compatible consumer suffixes, 87 rejected producer/consumer mutations; 5 traversal paths and 27 rejected traversal mutations; 3 local chains and 21 local-chain rejects; 6 conditional fresh-list paths and 27 rejects; no liveness or lowering");
