"use strict";
const assert=require("node:assert/strict");
const UNKNOWN=Symbol("opaque data, never materialized");
const base=0x03000a60;
// This disposable semantic model is only an oracle for proof criteria:
// it does not authorize the existing translator to collapse dispatches.
function proveCut({words,index=1,reachable=true,ends=[false,false],
    irq=false,dma=false,observer=false,checkpoint=false,frame=false,cancel=false,
    retireKnown=false,mayFault=false,deadlineExact=false}){
    if(!reachable||irq||dma||observer||checkpoint||frame||cancel||mayFault||
        !deadlineExact||!retireKnown||ends.some(Boolean)||index>=words.length-1||
        words[index]!==UNKNOWN||!Number.isInteger(words[index+1]))return null;
    return {retirementModel:"exact atomic window required",overwrite:words[index+1]};
}
function abstractCopy(words,backing){
    const missing=new Set(), executable=new Set([base+4,base+5,base+6,base+7]);
    const store=(address,value)=>{
        for(let d=0;d<4;d++){
            if(value===UNKNOWN){missing.add(address+d);executable.delete(address+d);}
            else {backing.set(address+d,(value>>>(8*d))&255);missing.delete(address+d);}
        }
    };
    words.forEach((v,i)=>store(base+i*4,v));
    return {backing,missing,executable,visibleR0:words[words.length-1]};
}
const words=[0x6ce83291,UNKNOWN,0x127bf4a3];
const assumptions={words,retireKnown:true,deadlineExact:true};
assert.ok(proveCut(assumptions));
for(const flag of ["irq","dma","observer","checkpoint","frame","cancel","mayFault"])
    assert.equal(proveCut({...assumptions,[flag]:true}),null);
for(const flag of ["reachable","retireKnown","deadlineExact"])
    assert.equal(proveCut({...assumptions,[flag]:false}),null);
assert.equal(proveCut({...assumptions,ends:[true,false]}),null);
assert.equal(proveCut({...assumptions,words:[words[0],UNKNOWN]}),null);
assert.equal(proveCut({...assumptions,words:[words[0],UNKNOWN,UNKNOWN,words[2]]}),null);
const old=new Map([[base+4,0xae],[base+5,0x4b],[base+6,0xcd],[base+7,0x15]]);
const model=abstractCopy(words,old);
for(const [i,x] of [0xae,0x4b,0xcd,0x15].entries()){
    const a=base+4+i;
    assert.equal(model.backing.get(a),x); // no store, not even zero
    assert.equal(model.missing.has(a),true);
    assert.equal(model.executable.has(a),false);
}
assert.equal(model.visibleR0,words[2]);
console.log("PASS hypothetical exact closed transfer; all observers/cuts/unproved final value rejected");
