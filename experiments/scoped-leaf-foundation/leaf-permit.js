"use strict";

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
