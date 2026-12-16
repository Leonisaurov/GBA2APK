"use strict";
const {inspectTraversal}=require("./thumb-list-widget-traversal");

// Audit only: the producer keeps its incoming owner in r4 and its final
// store ends at producer+38. Require literal fall-through from that store
// to the guarded traversal, without an intervening instruction. This ties
// the register definitions on one local path, not allocation provenance,
// external entry exclusion, or live link ownership.
function inspectLocalChain(rom,producer,entry,end){
    if(!Buffer.isBuffer(rom)||!Number.isSafeInteger(producer)||
       producer<0xcc||producer+38>rom.length||!Number.isSafeInteger(entry)||
       !Number.isSafeInteger(end)||end<entry+10||end>rom.length)return null;
    const start=producer+38;
    const traversal=inspectTraversal(rom,producer,start,entry,end,4);
    return traversal?{producer,producerEntry:producer-12,ownerDefinition:producer-8,
        lastPublicationStore:producer+36,traversal}:null;
}
// Conditional typed resource receipt, not an AOT admission. With a live
// 12-byte owner disjoint from both allocations, and two disjoint successful
// allocations whose callees preserve the previously established object
// bytes, the checked producer builds exactly one node. Constructor stores
// clear owner.head and set owner.tail to owner; the checked append loads
// that tail, writes owner into node.next and the old tail into node.prev,
// then sets owner.head and owner.tail to node. The second hop therefore
// returns to the non-null sentinel, not a widget node. A null guard cannot
// distinguish this sentinel from a live node. Its +8 field is the count.
// No allocator lifetime, aliasing, or alternate-entry premises are proved.
function describeFreshListPath(rom,producer,entry,end){
    const chain=inspectLocalChain(rom,producer,entry,end);
    if(!chain)return null;
    const {steps,consumer}=chain.traversal;
    const first=steps[0],second=steps[1];
    return {
        producerEntry:chain.producerEntry,
        ownerRegister:chain.traversal.owner,
        headLoad:first.load,
        path:second
            ?{kind:"owner-sentinel",guard:second.guard,payloadLoad:consumer.loads[0]}
            :{kind:"local-widget",call:consumer.call,slot24:consumer.slot24},
        requires:["live-writable-disjoint-owner-widget-node","allocator-returns-and-preserves-state",
            "execution-enters-through-producer"]
    };
}

module.exports={inspectLocalChain,describeFreshListPath};
