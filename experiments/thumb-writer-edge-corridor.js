"use strict";
// Compiler experiment only: describe an optional edge-local certificate
// without changing original code, discovery roots, or ordinary destinations.
function planCorridor({edges, ordinaryKeys, typedEdges}) {
    if(!Array.isArray(edges)||edges.length!==4||!(ordinaryKeys instanceof Set)||!(typedEdges instanceof Map))return null;
    const code=x=>Number.isInteger(x)&&x>=0x080000c0&&x<0x0a000000&&(x&1)===1;
    const names=["prologue","table","case","link"], origins=new Set();
    const frozen=[];
    const exact=(a,b)=>a && a.kind===b.kind&&a.from===b.from&&a.site===b.site&&a.to===b.to&&
        a.index===b.index&&a.link===b.link;
    for(let i=0;i<edges.length;i++){
        const e=edges[i];
        if(!e||e.kind!==names[i]||![e.from,e.site,e.to].every(code)||
            !ordinaryKeys.has(e.from)||!ordinaryKeys.has(e.to)||origins.has(e.from)||
            e.site<e.from||(i&&e.from!==frozen[i-1].to))return null;
        if(i===1&&(!Number.isInteger(e.index)||e.index<0||e.index>15))return null;
        if(i===3&&(e.link!==e.site+4||!ordinaryKeys.has(e.link)))return null;
        const observed=typedEdges.get(e.from);
        // Positive proof from this predecessor only; other incoming edges
        // can remain unresolved and keep following the original route.
        if(!Array.isArray(observed)||observed.filter(x=>exact(x,e)).length!==1)return null;
        origins.add(e.from);frozen.push(Object.freeze({...e}));
    }
    if(origins.has(frozen[3].to)||origins.has(frozen[3].link)||frozen[3].to===frozen[3].link)return null;
    return Object.freeze({kind:"edge-local-corridor/v1",
        edges:Object.freeze(frozen),fallback:"original",globalRoots:Object.freeze([])});
}
// Host-side interpretation of the plan for original synthetic tests only.
// edge and state events represent observations from a trusted compiler/host,
// not values or identifiers the guest can provide. No useful token survives
// an unknown edge, replacement of the owner lifetime, or guest time/epoch cut.
function simulateCorridor(plan) {
    let token=null;
    const ram=(x,end)=>Number.isSafeInteger(x)&&x%4===0&&
        ((x>=0x02000000&&x+end<=0x02040000)||(x>=0x03000000&&x+end<=0x03008000));
    return Object.freeze({invalidate(){token=null;},advance(edge,state,ordinary){
        // No mutation of the original instruction effects or normal target.
        // Ordinary continuation executes even when admission fails.
        let value;
        try { value=ordinary(); }
        catch(error){token=null;throw error;}
        const i=token?token.index:0,e=plan.edges[i];
        let admitted=false;
        const matches=(a,b)=>a&&a.kind===b.kind&&a.from===b.from&&a.site===b.site&&
            a.to===b.to&&(b.index===undefined||a.index===b.index)&&
            (b.link===undefined||a.link===b.link);
        if(!matches(edge,e)||!state||state.boundaryOpen!==false||!ram(state.owner,8)||
            !ram(state.sp,4)||!Number.isSafeInteger(state.epoch)||!Number.isSafeInteger(state.serial)||
            !Number.isSafeInteger(state.lifetime)||state.r4!==state.owner){
            token=null;
        }else if(i===0){
            if(state.savedOwner===state.owner&&state.savedFrame===state.sp){
                token={index:1,epoch:state.epoch,serial:state.serial,owner:state.owner,
                    lifetime:state.lifetime,sp:state.sp};
            }
        }else{
            const valid=state.epoch===token.epoch&&state.serial===token.serial+1&&
                state.owner===token.owner&&state.lifetime===token.lifetime&&state.sp===token.sp;
            if(!valid){token=null;}
            else if(i===3){
                // Actual writer arguments and BL side effects must remain
                // observable and authenticated; this is not a replacement BL.
                admitted=state.r0===token.owner&&state.lr===e.link;
                token=null;
            }else{
                token={...token,index:i+1,serial:state.serial};
            }
        }
        return {value,admitted};
    }});
}
module.exports={planCorridor,simulateCorridor};
