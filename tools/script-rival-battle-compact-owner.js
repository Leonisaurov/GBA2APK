"use strict";
const compact=require("./script-compact-message"),closer=require("./script-compact-close"),
    look=require("./script-lookahead"),trigger=require("./script-rival-field-trigger");
const R=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;

// Rebind the compact child to the last warm-up pair, never to the
// following Oak APPLY. The renderer qualifies this source independently.
function discover(rom,{motion,catalog,decode}={},isProtected=()=>false){
    const t=motion?.trigger,{base,end,runner,offset}=motion??{},prior=t?.release?.dialogue?.intro,
        parent=motion?.frontier;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    if(motion?.kind!=="rival-battle-initial-motion"||t?.kind!=="rival-battle-coordinate-trigger"||
        !["base","end","runner"].every(k=>motion[k]===t[k]&&prior?.[k]===t[k])||
        offset!==t.common+6||parent!==t.common+26||motion.records?.length!==4||
        motion.streams?.length!==2||!prior||!fit(parent,9)||!fit(base,end-base)||
        typeof isProtected!=="function"||typeof decode!=="function"||
        isProtected(parent,9)!==false)return null;
    const c=compact.discover(rom,{catalog,movement:{...motion,offset:parent-10,records:motion.records.slice(2)}});
    if(!c||c.parent!==parent||c.continuation!==parent+8||
        !["child","cart","childCursor","standardSite","buttonReturnCursor","messageHandler"].every(k=>c[k]===prior[k])||
        c.records[1]?.operands?.join()!=="4"||c.source===prior.source)return null;
    const at=c.continuation,opcode=rom.readUInt8(at-R),slot=base+4*opcode,target=slot<end?rom.readUInt32LE(slot-R):0,
        close={offset:at,opcode,target,kind:"close-message",params:[],operands:[]};
    if(target!==t.release.dialogue.approach?.nickname?.close?.target||
        !closer.proveClose(rom,{close:target,busyYield:c.nativeYields[0]?.tag,messageHandler:c.messageHandler}))return null;
    const edge=look.proveParent(rom,{compact:c,wait:close}),tokens=decode(rom,c.source,c.source+160),
        textEnd=tokens?.at(-1)?.address+1;
    if(!edge||!tokens?.length||tokens[0].address!==c.source||tokens.at(-1).kind!=="end"||
        tokens.filter(x=>x.kind==="placeholder").map(x=>x.operands[0]).join()!=="6,1"||
        tokens.some(x=>!["glyph","placeholder","break","end"].includes(x.kind))||
        !fit(c.source,textEnd-c.source)||textEnd-c.source>160||isProtected(c.source,textEnd-c.source)!==false||
        [[parent,9],[c.child,8],[c.cart,4],[base,end-base],[runner-16,136],...motion.streams.map(s=>[
            s.movement.start,s.movement.end-s.movement.start])].some(([x,n])=>over(c.source,textEnd-c.source,x,n)))return null;
    return {kind:"rival-battle-compact-owner",motion,base,end,runner,ctx:t.release.ctx,offset:parent,frontier:at+1,
        compact:c,close,edge,text:{source:c.source,end:textEnd,width:textEnd-c.source,placeholders:[6,1]},
        records:[...c.records.slice(0,2),close],child:c.records.slice(2),
        targets:[...new Set([...c.records,close].flatMap(r=>[r.target,...(r.nativeYield?[r.nativeYield.tag]:[])]))]};
}
function emitGate(motion,q,tile){return trigger.emitGate(motion?.trigger,tile,"compact",motion,q);}
function emitPeekGate(motion,q,tile,edge=q?.edge){
    return edge===q?.edge?trigger.emitGate(motion?.trigger,tile,"compact-peek",motion,q):null;
}
module.exports={discover,emitGate,emitPeekGate};
