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
module.exports={inspectLocalChain};
