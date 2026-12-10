"use strict";
const assert=require("node:assert/strict");
const {discovery,minted,accepts,acceptsPhase0}=require("./retained-sprite-discovery");
function fixture(k) {
    const a=p=>0x08000301+k*0x2c2+p;
    const sprite={base:k?0x03001a00:0x02026c00,stride:k?56:36,count:k?21:32,callback:12,active:32};
    const task={base:k?0x02003100:0x03004100,stride:k?44:28,count:k?12:8,ownerLow:16,ownerHigh:18,callback:4,active:25,dispatcher:a(0x164)};
    const owner={extent:76,taskId:30,spritePtr:44};
    const setter={functionEntry:a(0x24),continuation:a(0x2c),site:a(0x38),savedLink:a(0x90),
        callerTarget:a(0x24),target:a(0xf0),receiver:"fresh-owner-slot",ownerPtrOffset:44,targetSource:"literal",
        width:4,storeOffset:12,ownerPreservedByHelper:true};
    const dispatch={site:a(0x194),link:a(0x198),veneer:a(0x1e0),base:sprite.base,stride:sprite.stride,count:sprite.count,
        receiver:"same-row",mode:"bx",callbackOffset:12,activeOffset:32,activeMask:1,operandReg:1,receiverReg:0};
    const phase={branch:a(0xfe),allowed:a(0x106),returnEdge:a(0x11c),sample:"cmp-equal-saved-flags",reg:k?6:2,equalTo:0};
    return {sprite,task,owner,setter,dispatch,phase};
}
for(const k of [0,1]){
    const plan=fixture(k),c=discovery(plan); assert(c);
    assert.deepEqual(c.globalRoots,[]); assert(c.requiresIndependentScopeClosure);
    assert.equal(c.sourceStore,plan.setter.site&~1); assert.equal(c.target,plan.setter.target);
    const staticBad={sprite:[{count:257},{stride:35},{callback:13},{active:12}],
        task:[{ownerHigh:20},{ownerLow:4},{callback:16},{base:plan.sprite.base}],
        owner:[{taskId:44},{spritePtr:46}],setter:[{targetSource:"unknown"},{receiver:"other-row"},{width:2},
        {callerTarget:plan.setter.functionEntry+2},{ownerPreservedByHelper:false},{target:plan.setter.target^1}],
        dispatch:[{base:plan.sprite.base+4},{stride:99},{link:plan.dispatch.link+2},{callbackOffset:16},
        {activeMask:2},{receiverReg:2},{operandReg:3}],phase:[{sample:"fresh-reread"},{equalTo:1}]};
    for(const [prop,patches] of Object.entries(staticBad))
        for(const patch of patches)assert.equal(discovery({...plan,[prop]:{...plan[prop],...patch}}),null);
    const owner=k?0x030003a0:0x02001100,sprite=c.sprite.base+c.sprite.stride*6;
    const gen={row:13,task:14,owner:12,reset:1};
    const store={address:c.sourceStore,writerContinuation:c.writerContinuation,writerSavedLink:c.writerSavedLink,
        value:c.target,owner,taskId:4,sprite,ownerSlot:sprite,ownerTaskId:4,taskAddress:c.task.base+c.task.stride*4,
        taskActive:1,taskCallback:c.actorDispatcher,taskOwner:owner,active:1,generation:gen};
    const token=minted(c,store); assert(token);
    for(const patch of [{owner:0},{owner:owner+1},{ownerSlot:sprite+c.sprite.stride},{taskOwner:owner+4},
        {taskId:-1},{taskId:c.task.count},{ownerTaskId:5},{taskAddress:c.task.base+c.task.stride*3},{active:0},
        {taskActive:0},{taskCallback:c.actorDispatcher+2},
        {sprite:c.sprite.base+c.sprite.stride*c.sprite.count,ownerSlot:c.sprite.base+c.sprite.stride*c.sprite.count},
        {address:c.sourceStore+2},{writerContinuation:c.writerContinuation+2},{writerSavedLink:c.writerSavedLink+2},
        {generation:{...gen,row:-1}}])assert.equal(minted(c,{...store,...patch}),null);
    const edge={pc:c.dispatchVeneer,link:c.dispatchLink,r0:sprite,r1:c.target,currentCallback:c.target,mode:0x3f,active:1,generation:gen};
    assert(accepts(c,token,edge)); assert(!accepts(c,{...token},edge));
    for(const patch of [{pc:c.target},{pc:c.target+2},{link:c.dispatchLink+2},{r0:sprite+c.sprite.stride},{r1:c.target^1},
        {currentCallback:c.target+2},{active:0},{mode:0x32},{mode:0x1f},
        {generation:{...gen,row:14}},{generation:{...gen,task:15}},{generation:{...gen,owner:13}},{generation:{...gen,reset:2}}])
        assert(!accepts(c,token,{...edge,...patch}));
    assert(accepts(c,token,edge)); // Each actual invocation still needs its own one-shot permit.
    const phase={from:c.phase0Branch,to:c.phase0Edge,reg:c.phaseReg,sample:0,cpsr:0x4000003f};
    assert(acceptsPhase0(c,phase));
    for(const patch of [{sample:1},{sample:2},{cpsr:0},{from:phase.from+2},{to:phase.to+2}])
        assert(!acceptsPhase0(c,{...phase,...patch}));
}
console.log("PASS: 2 relocated synthetic plans; no global roots; owner/index/lifecycle and sampled phase checks");
