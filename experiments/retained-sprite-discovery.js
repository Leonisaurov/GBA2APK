"use strict";
// No guest bytes. This verifies a bounded contract over semantic facts
// supplied by decoders/effect analyzers; it is not itself an ISA scanner.
const tokens = new WeakSet();
const int = Number.isSafeInteger;
const positive = x => int(x) && x > 0;
const thumb = x => int(x) && x >= 0x080000c1 && x < 0x0a000000 && (x & 1) === 1;
const lane = (offset, width, stride) => int(offset) && offset >= 0 && offset+width <= stride && offset%width === 0;
const ram = (base, bytes) => int(base) && positive(bytes) && base%4 === 0 &&
    ((base >= 0x02000000 && base+bytes <= 0x02040000) || (base >= 0x03000000 && base+bytes <= 0x03008000));
function canonical(table) {
    return table && positive(table.stride) && table.stride%4 === 0 && positive(table.count) &&
        table.count <= 256 && ram(table.base,table.stride*table.count);
}
const overlap = (a, n, b, m) => a < b+m && b < a+n;
function discovery(plan) {
    const {sprite, task, owner, setter, dispatch, phase} = plan;
    if (!canonical(sprite) || !canonical(task) ||
        overlap(sprite.base,sprite.stride*sprite.count,task.base,task.stride*task.count) ||
        !owner || !positive(owner.extent) || !lane(owner.taskId,1,owner.extent) || !lane(owner.spritePtr,4,owner.extent) ||
        overlap(owner.taskId,1,owner.spritePtr,4) ||
        !lane(sprite.callback,4,sprite.stride) || !lane(sprite.active,1,sprite.stride) ||
        overlap(sprite.callback,4,sprite.active,1) ||
        !lane(task.callback,4,task.stride) || !lane(task.active,1,task.stride) ||
        !lane(task.ownerLow,2,task.stride) || !lane(task.ownerHigh,2,task.stride) || task.ownerHigh !== task.ownerLow+2 ||
        overlap(task.callback,4,task.ownerLow,4) || overlap(task.callback,4,task.active,1) ||
        overlap(task.active,1,task.ownerLow,4) || !thumb(task.dispatcher)) return null;
    if (!setter || !thumb(setter.functionEntry) || !thumb(setter.site) || !thumb(setter.continuation) ||
        !thumb(setter.savedLink) || !thumb(setter.callerTarget) || !thumb(setter.target) ||
        setter.callerTarget !== setter.functionEntry || setter.site <= setter.functionEntry ||
        setter.continuation < setter.functionEntry || setter.continuation >= setter.site ||
        setter.receiver !== "fresh-owner-slot" || setter.ownerPtrOffset !== owner.spritePtr ||
        setter.targetSource !== "literal" || setter.width !== 4 || setter.storeOffset !== sprite.callback ||
        setter.ownerPreservedByHelper !== true) return null;
    if (!dispatch || !thumb(dispatch.site) || !thumb(dispatch.veneer) || !thumb(dispatch.link) ||
        dispatch.link !== dispatch.site+4 || dispatch.base !== sprite.base || dispatch.stride !== sprite.stride ||
        dispatch.count !== sprite.count || dispatch.receiver !== "same-row" || dispatch.mode !== "bx" ||
        dispatch.callbackOffset !== sprite.callback || dispatch.activeOffset !== sprite.active || dispatch.activeMask !== 1 ||
        dispatch.operandReg !== 1 || dispatch.receiverReg !== 0) return null;
    if (!phase || !thumb(phase.branch) || !thumb(phase.allowed) || !thumb(phase.returnEdge) ||
        phase.branch <= setter.target || phase.allowed <= phase.branch || phase.returnEdge <= phase.allowed ||
        phase.returnEdge - setter.target >= 1024 || phase.sample !== "cmp-equal-saved-flags" ||
        !int(phase.reg) || phase.reg < 0 || phase.reg > 7 || phase.equalTo !== 0) return null;
    return Object.freeze({kind:"retained-sprite-candidate/v1", globalRoots:Object.freeze([]), requiresIndependentScopeClosure:true,
        sourceStore:setter.site&~1, writerContinuation:setter.continuation, writerSavedLink:setter.savedLink,
        dispatcherCall:dispatch.site&~1,dispatchVeneer:dispatch.veneer,dispatchLink:dispatch.link,
        actorDispatcher:task.dispatcher,spriteBase:sprite.base,taskBase:task.base,target:setter.target,
        phase0Branch:phase.branch&~1,phase0Edge:phase.allowed&~1,returnEdge:phase.returnEdge&~1,phaseReg:phase.reg,
        sprite:Object.freeze({...sprite}),task:Object.freeze({...task}),owner:Object.freeze({...owner})});
}
function minted(c, s) {
    if (!c || s.address !== c.sourceStore || s.writerContinuation !== c.writerContinuation ||
        s.writerSavedLink !== c.writerSavedLink || s.value !== c.target || !ram(s.owner,c.owner.extent) ||
        !int(s.taskId) || s.taskId < 0 || s.taskId >= c.task.count || s.ownerTaskId !== s.taskId ||
        s.taskAddress !== c.task.base+c.task.stride*s.taskId || s.taskActive !== 1 || s.taskCallback !== c.task.dispatcher ||
        s.taskOwner !== s.owner || s.ownerSlot !== s.sprite || !int(s.sprite) || s.sprite < c.sprite.base ||
        s.sprite >= c.sprite.base+c.sprite.stride*c.sprite.count || (s.sprite-c.sprite.base)%c.sprite.stride !== 0 ||
        !(s.active&1) || !s.generation ||
        !["row","task","owner","reset"].every(k=>int(s.generation[k])&&s.generation[k]>=0)) return null;
    const token=Object.freeze({c,sprite:s.sprite,owner:s.owner,taskId:s.taskId,generation:Object.freeze({...s.generation})});
    tokens.add(token);
    return token;
}
function accepts(c, token, e) {
    return Boolean(token && tokens.has(token) && token.c === c && e.pc === c.dispatchVeneer &&
        e.link === c.dispatchLink && e.r0 === token.sprite && e.r1 === c.target && e.currentCallback === c.target &&
        (e.active&1) && (e.mode&0x20) && ((e.mode&31)===0x1f || (e.mode&31)===0x10) &&
        e.generation && ["row","task","owner","reset"].every(k=>e.generation[k]===token.generation[k]));
}
function acceptsPhase0(c,e) {
    return Boolean(c && e.from === c.phase0Branch && e.to === c.phase0Edge &&
        e.reg === c.phaseReg && e.sample === 0 && (e.cpsr&0x40000000));
}
module.exports={discovery,minted,accepts,acceptsPhase0};
