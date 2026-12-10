"use strict";
const {isProvedFrame}=require("./leaf-proof");

// Experimental trusted-runtime contract, not a Game hook. Region writes,
// observable boundaries, and reset must arrive from authoritative host
// sites, never by trusting guest values or a diagnostic block observer.
function bind(plan, readSlot, memory) {
    let permit=null;
    const cancel=()=>{permit=null;};
    const intersects=(lo,hi,p)=>lo<p.row+plan.objectSize&&p.row<hi;
    function mint(edge, row, link, mode){
        if(permit){cancel();return false;}
        if(edge!==plan.edge||mode!==0x3f||!memory.validCanonicalRow(row,plan.objectSize)||
           !memory.validCallerReturn(link)||readSlot(row)!==plan.entry)return false;
        permit={row,link,mode};return true;
    }
    function write(lo,width) {
        // Malformed/noncanonical notices cancel rather than treating an
        // unknown alias as disjoint. All covered CPU/DMA/other writers
        // must invoke this before mutation, including equal-value writes.
        if(permit&&(!memory.validCanonicalWrite(lo,width)||intersects(lo,lo+width,permit)))cancel();
    }
    function redeem(key,row,link,mode) {
        const a=permit;cancel(); // Every next-dispatch attempt burns authority.
        return !!a&&key===plan.entry&&row===a.row&&link===a.link&&mode===a.mode&&readSlot(row)===key;
    }
    return Object.freeze({mint,write,redeem,interrupt:cancel,checkpoint:cancel,reset:cancel});
}
module.exports={bind};

// Host-side continuation contract for the framed one-call fixture. Its
// producer is the previously authorized private frame, not guest memory
// or an arbitrary return site found by a debugger. IRQ is conservative:
// there is no authenticated suspension mechanism in this contract.
function bindFramed(plan, memory) {
    if(!isProvedFrame(plan))throw Error("unproved frame");
    let open=null;
    const cancel=()=>{open=null;};
    const fail=()=>{cancel();return false;};
    const owned=(row,sp,mode)=>!!open&&open.row===row&&open.bodySp===sp&&open.mode===mode;
    function call(site,row,outerSp,bodySp,callerLink,slotLink,target,lr,mode){
        if(open||plan.calls.length!==1)return fail();
        const c=plan.calls[0];
        if(mode!==0x3f||(callerLink&1)!==1||bodySp!==outerSp+c.spDelta||
           !memory.canonicalStack(bodySp,outerSp-bodySp)||!memory.canonicalRow(row,plan.objectSize)||
           (row<outerSp&&bodySp<row+plan.objectSize)||slotLink!==callerLink||
           site!==c.pc||target!==c.entry||lr!==c.continuation)return fail();
        open={c,row,outerSp,bodySp,callerLink,mode,state:"outside"};return true;
    }
    function returned(site,row,sp,lr,mode){
        if(!owned(row,sp,mode)||open.state!=="outside"||
           !open.c.returns.includes(site)||lr!==open.c.continuation)return fail();
        open.state="return-observed";return true;
    }
    function continueAt(key,row,sp,mode){
        if(!owned(row,sp,mode)||open.state!=="return-observed"||key!==open.c.continuation)return fail();
        open.state="private-body";return true;
    }
    function finish(site,restoredSp,restoredR0,mode){
        const a=open;cancel();
        return !!a&&a.state==="private-body"&&site===plan.sites.at(-1).pc&&
            restoredSp===a.outerSp&&restoredR0===a.callerLink&&mode===a.mode;
    }
    function write(lo,width){
        if(open&&(!memory.canonicalWrite(lo,width)||
           (lo<open.outerSp&&open.bodySp<lo+width)))cancel();
    }
    return Object.freeze({call,returned,continueAt,finish,write,interrupt:cancel,
        checkpoint:cancel,reset:cancel,otherDispatch:cancel});
}
module.exports.bindFramed=bindFramed;
