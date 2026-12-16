"use strict";
const {inspectConsumer}=require("./thumb-list-widget-consumer");

// Audit the contiguous path from list sentinel through at most one next
// link. Owner provenance, intervening entries, and the links' lifetime
// are deliberately NOT inferred from this sequence.
function inspectTraversal(rom,producer,start,entry,end,owner){
    if(![start,entry,end,owner].every(Number.isInteger)||owner<4||owner>7||
       start<0xc0||entry>rom.length||((start|entry)&1)||
       ![6,12].includes(entry-start))return null;
    const h=p=>rom.readUInt16LE(p);
    let p=start,n=owner;
    const steps=[];
    while(p<entry){
        const load=h(p),node=load&7;
        // Node next is +0 (append helper writes node+0). Do not assume
        // that an arbitrary other loaded field is a link.
        if(load!==(0x6800|(n<<3)|node)||node===owner||
           h(p+2)!==(0x2800|(node<<8)))return null;
        const beq=h(p+4);
        if((beq&0xff00)!==0xd000)return null;
        const exit=p+8+((beq<<24)>>23);
        if(exit<end||exit+2>rom.length)return null;
        if(steps.length&&steps[0].nullExit!==exit)return null;
        steps.push({load:p,guard:p+4,source:n,node,nullExit:exit});
        n=node;p+=6;
    }
    const consumer=inspectConsumer(rom,producer,entry,end,n);
    return consumer&&(consumer.veneer<start||consumer.veneer>=entry)?{owner,start,steps,consumer}:null;
}

module.exports={inspectTraversal};
