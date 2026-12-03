"use strict";
const a=require("node:assert/strict");
// Synthetic differential fixture: framing comes from the consumer contract,
// never from sniffing the byte contents. Reading is part of the observation.
function run(form, extent, bytes, decode = b => b===10?"LF":b===0?"NUL":b) {
    const reads=[],events=[];
    for(let i=0;i<extent;i++){
        a.ok(i<bytes.length,"read escaped available source");
        reads.push(i);
        const b=bytes[i];
        if(form==="nul"&&b===0)return {reads,events,terminated:true};
        const token=decode(b);
        if(token!==null)events.push(token);
    }
    return {reads,events,terminated:form==="length"};
}
const both=[65,0,10,66,0,67];
a.deepEqual(run("length",4,both),{reads:[0,1,2,3],events:[65,"NUL","LF",66],terminated:true});
a.deepEqual(run("nul",4,both),{reads:[0,1],events:[65],terminated:true});
// Same visible events do not establish equal accesses or success semantics.
const hidden=[65,0,0,90];
const ignoreZero=b=>b===0?null:b;
const len=run("length",3,hidden,ignoreZero),nul=run("nul",3,hidden,ignoreZero);
a.deepEqual(len.events,nul.events);
a.notDeepEqual(len.reads,nul.reads);
// NUL just beyond the ownership boundary does not validate the sentinel form.
const next=[65,10,66,0];
a.deepEqual(run("nul",3,next),{reads:[0,1,2],events:[65,"LF",66],terminated:false});
a.deepEqual(run("length",3,next),{reads:[0,1,2],events:[65,"LF",66],terminated:true});
// Empty explicit string reads nothing, whereas an empty sentinel string
// requires an observed NUL in its own permitted byte.
a.deepEqual(run("length",0,[0]),{reads:[],events:[],terminated:true});
a.deepEqual(run("nul",1,[0]),{reads:[0],events:[],terminated:true});
a.deepEqual(run("nul",0,[0]),{reads:[],events:[],terminated:false});
console.log("menu framing fixture: tokens, observed reads and termination distinguished");
