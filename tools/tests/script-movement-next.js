"use strict";
const assert=require("node:assert/strict"),{discover}=require("../script-movement-next"),ROM=0x08000000;
for(let id=0;id<2;id++){
    const r=Buffer.alloc(0x4000),delta=id*0x640,run=0x240+delta,half=run+136,bx=run+170,
        playCmd=run+190,play=run+240,driver=run+300,start=run+365,
        applyHandler=run+380,waitHandler=run+400,table=run+440,end=table+4*(40+id),
        songs=0x2500+delta,players=songs+0x200,source=0x3100+delta,second=source+0x60,
        firstApply=source+0x90,firstWait=firstApply+7,sound=firstWait+3,apply2=sound+3,wait2=apply2+7,
        audioId=5+id,mode=0x02002000+delta,status=0x03001304+delta,
        [applyOp,waitOp,soundOp]=[7+id,24+id,28+id],
        h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v>>>0,p),
        ops=(p,...v)=>v.forEach((x,i)=>h(p+2*i,x)),
        bl=(p,q)=>{const d=q-p-4;ops(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        lit=(p,j,q,v)=>{h(p,0x4800|j<<8|((q-((p+4)&~3))>>2));w(q,v);};
    ops(run,0xb510,0x1c04,0x7860,0x2801,0xd019);
    ops(run+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    bl(run+106,bx);h(bx,0x4708);
    ops(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    h(playCmd,0xb500);bl(playCmd+2,half);ops(playCmd+6,0x0400,0x0c00);bl(playCmd+10,play);
    ops(playCmd+14,0x2000,0xbc02,0x4708);
    ops(play,0xb500,0x0400,0x0c01);lit(play+6,0,play+32,mode);
    ops(play+8,0x7800,0x2800,0xd106);lit(play+14,0,play+36,status);ops(play+16,0x7800,0x2802,0xd002,0x1c08);
    bl(play+24,driver);ops(play+28,0xbc01,0x4700);
    ops(driver,0xb500,0x0400);
    lit(driver+4,2,driver+36,ROM+songs);lit(driver+6,1,driver+40,ROM+players);
    ops(driver+8,0x0b40,0x1840,0x8883,0x0059,0x18c9,0x0089,0x1889,0x680a,0x6801,0x1c10);
    bl(driver+28,start-1);ops(driver+32,0xbc01,0x4700);h(start-1,0x4770);
    h(applyHandler,0xb500);h(waitHandler,0xb500);
    for(const [op,handler] of [[applyOp,applyHandler],[waitOp,waitHandler],[soundOp,playCmd]])
        w(table+4*op,ROM+handler+1);
    r.set([applyOp,255,0,0,0,0,0,waitOp,0,0,soundOp,0,0,applyOp,255,0,0,0,0,0,waitOp,0,0],firstApply);
    w(firstApply+3,ROM+source);w(apply2+3,ROM+second);h(sound+1,audioId);
    r.set([3+id,0xfe],source);r.set([9+id,0xfe],second);
    // Role proof is independent of audio table payload and movement bytes.
    r.readUInt32LE=function(p){
        assert(p<songs+8*audioId||p>=songs+8*audioId+8,"read unowned audio bank");
        return Buffer.prototype.readUInt32LE.call(this,p);
    };
    r.readUInt8=function(p){
        assert(p!==source&&p!==source+1&&p!==second&&p!==second+1,"read unowned movement data");
        return Buffer.prototype.readUInt8.call(this,p);
    };
    const previous={kind:"offline-structure-only",apply:{address:ROM+firstApply,handler:ROM+applyHandler+1},
        wait:{address:ROM+firstWait,handler:ROM+waitHandler+1},object:{id:255},
        readers:{half:ROM+half},movement:{role:"single-counted-sprite-action-then-terminal",start:ROM+source},
        task:{callback:ROM+bx+1}},
        row={previous,runner:ROM+run,base:ROM+table,end:ROM+end};
    const [p]=discover(r,[row]);
    assert.deepEqual(p.records,[{offset:ROM+sound,opcode:soundOp,target:ROM+playCmd+1,
        kind:"sound-effect",params:[2],operands:[audioId]}]);
    assert.deepEqual(p.targets,[ROM+playCmd+1]);
    assert.deepEqual(p.movementRequest,{apply:ROM+apply2,wait:ROM+wait2,runner:ROM+run,base:ROM+table,end:ROM+end});
    assert.equal(p.frontier,ROM+apply2);assert.equal(p.predecessor,ROM+firstWait);assert(!p.next);
    const next={...previous,apply:{...previous.apply,address:ROM+apply2},wait:{...previous.wait,address:ROM+wait2},
        movement:{role:"single-native-effect-action-then-terminal",start:ROM+second,end:ROM+second+2},action:{staticCallers:2}};
    assert.deepEqual(discover(r,[{...row,next}])[0].next,next);
    assert.equal(discover(r,[{...row,next:{...next,task:{callback:ROM+bx+3}}}])[0].next,undefined);
    assert.deepEqual(discover(r,[{...row,previous:{...previous,kind:"unchecked"}}]),[]);
    for(const [at,v,n=2] of [
        [table+4*soundOp,ROM+playCmd,4],[playCmd+6,0x0440],[half+4,0x7801],[play+12,0xd006],
        [play+36,mode,4],[driver+12,0x889b],[driver+36,0x08fffffc,4],
        [sound+1,0xffff],[firstWait+1,1],[run+86,0x1c51]
    ]){
        const bad=Buffer.from(r);if(n===4)bad.writeUInt32LE(v,at);else bad.writeUInt16LE(v,at);
        assert.deepEqual(discover(bad,[row]),[],"unexpected sound candidate after mutation "+at.toString(16));
    }
    for(const [at,v,n=2] of [[apply2+1,0],[wait2+1,1],[apply2+3,ROM+source,4]]){
        const bad=Buffer.from(r);if(n===4)bad.writeUInt32LE(v,at);else bad.writeUInt16LE(v,at);
        const [only]=discover(bad,[row]);
        assert(only&&only.records.length===1&&!only.movementRequest);
    }
}
console.log("PASS two relocated sound scopes, 30 negative controls, no audio/movement data grants");
