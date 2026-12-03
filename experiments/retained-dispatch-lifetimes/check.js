"use strict";
// Standalone contract model. Publication receipts and device horizons
// are supplied; this does not discover or authorize any real callback.
const assert=require("node:assert/strict");
const rowA=Object.freeze({owner:"garden",task:"render",row:"left"});
const rowB=Object.freeze({owner:"garden",task:"render",row:"right"});
const callback="bounded-increment";
function machine(){
    let epoch=Symbol(),retained=null,permit=null,frame=0,step=0;
    function invalidatePublication(){retained=null;permit=null;}
    function publish(row,name,authenticRetiredWrite){
        if(!authenticRetiredWrite || !Object.isFrozen(row)) return false;
        invalidatePublication();
        retained={row,name,epoch};
        return true;
    }
    function event(e){
        permit=null;
        if(e==="frame")frame++;
        if(e==="retire-other")step++;
        if(e==="owner-freed"||e==="restore"||e==="opaque-irq"||e==="opaque-dma"){
            epoch=Symbol();invalidatePublication();
        }
        if(e==="slot-rewritten"||e==="unknown-dispatch")invalidatePublication();
    }
    function mint(row,name,livePhase,cycles,fifoDeadline,pendingIrq){
        permit=null;
        if(!retained||retained.row!==row||retained.name!==name||retained.epoch!==epoch||
            pendingIrq||livePhase!=="bounded-counter"||!Number.isInteger(cycles)||cycles<=0||
            !Number.isInteger(fifoDeadline)||cycles>=fifoDeadline)return null;
        permit={row,name,epoch,frame,next:step+1,phase:livePhase};
        return permit;
    }
    function consume(t,row,name,livePhase){
        const a=permit;permit=null;step++;
        return !!a&&a===t&&retained?.epoch===epoch&&a.epoch===epoch&&a.frame===frame&&a.next===step&&
            a.row===row&&a.name===name&&a.phase===livePhase;
    }
    return {publish,event,mint,consume};
}
const m=machine();
const get=(phase="bounded-counter",cycles=3,deadline=7,irq=false,row=rowA)=>m.mint(row,callback,phase,cycles,deadline,irq);
const use=(t,phase="bounded-counter",row=rowA)=>m.consume(t,row,callback,phase);
assert.equal(get(),null); // public PC or matching prefilled slot cannot mint
assert.equal(m.publish(rowA,callback,false),false);
assert.equal(m.publish(rowA,callback,true),true);
m.event("retire-other");m.event("frame");m.event("retire-other");
const t=get();assert.ok(t&&use(t));
assert.equal(use(t),false); // grant is one-shot even if slot has not changed
const staleFrame=get();m.event("frame");assert.equal(use(staleFrame),false);
assert.ok(get()); // surviving publisher epoch, but not surviving grant
const staleIrq=get();m.event("proved-write-free-irq");
assert.equal(use(staleIrq),false);
assert.equal(get("audio-call"),null); // re-sample phase after an interrupt
assert.ok(use(get())); // fresh valid grant, with phase proved again
assert.equal(get("bounded-counter",7,7),null); // inclusive deadline rejects
assert.equal(get("bounded-counter",8,7),null);
assert.equal(get("bounded-counter",3,7,true),null);
assert.equal(get("bounded-counter",3,7,false,rowB),null);
const raced=get();
assert.equal(use(raced,"audio-call"),false); // do not reuse a stale value
assert.equal(use(raced),false);
for(const e of ["slot-rewritten","opaque-irq","opaque-dma","restore","owner-freed","unknown-dispatch"]){
    assert.equal(m.publish(rowA,callback,true),true);
    const before=get();m.event(e);
    assert.equal(use(before),false);assert.equal(get(),null);
}
console.log("PASS: retained publication and per-dispatch authority have separate lifetimes; unknown phase/IRQ/DMA fail closed");
