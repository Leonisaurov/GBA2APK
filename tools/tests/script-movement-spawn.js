"use strict";
const assert=require("node:assert/strict"),{discover}=require("../script-movement-spawn"),ROM=0x08000000;
for(let id=0;id<2;id++){
    const r=Buffer.alloc(0x4000),d=id*0x680,run=0x280+d,half=run+140,bx0=run+170,bx1=run+174,
        delay=run+180,tick=run+220,spawn=run+280,varGet=run+326,varPtr=run+368,
        spawnByMap=run+450,lookup=run+536,find=run+620,applyBody=run+694,waitBody=run+706,
        interp=run+736,end=interp+4*(42+id),source=0x2300+d,apply=source+32,wait=apply+7,
        objectRange=0x2980+d,events=objectRange+80,coords=events+32,coordinateRow=coords+16*id,
        ramSave=0x03001600+d,ramHeader=0x02001500+d,timer=0x02001400+d,local=8+id,
        [opDelay,opSpawn,opApply,opWait]=[11+id,25+id,29+id,37+id],
        h=(p,v)=>r.writeUInt16LE(v,p),w=(p,v)=>r.writeUInt32LE(v>>>0,p),
        seq=(p,...a)=>a.forEach((v,i)=>h(p+2*i,v)),
        bl=(p,q)=>{const d=q-p-4;seq(p,0xf000|((d>>12)&2047),0xf800|((d>>1)&2047));},
        b=(p,q)=>h(p,0xe000|((q-p-4)>>1&2047)),
        lit=(p,r,q,v)=>{h(p,0x4800|r<<8|((q-((p+4)&~3))>>2));w(q,v);};
    seq(run-16,0x2202,0x7042,0x6041,0x4770);
    seq(run,0xb510,0x1c04,0x7860,0x2801,0xd019);
    seq(run+12,0xdc02,0x2800,0xd00e,0xe030,0x2802,0xd12e,0x6860,0x2800,0xd00d);bl(run+30,bx0);
    seq(run+34,0x0600,0x0e00,0x2801,0xd125,0x7060);
    seq(run+84,0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20);
    bl(run+106,bx1);h(bx0,0x4700);h(bx1,0x4708);
    seq(half,0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770);
    seq(delay,0xb510,0x1c04);bl(delay+4,half);lit(delay+8,1,delay+28,timer);h(delay+10,0x8008);
    lit(delay+12,1,delay+32,ROM+tick+1);h(delay+14,0x1c20);bl(delay+16,run-16);
    seq(delay+20,0x2001,0xbc10,0xbc02,0x4708);
    h(tick,0xb500);lit(tick+2,1,tick+20,timer);
    seq(tick+4,0x8808,0x3801,0x8008,0x0400,0x2800,0xd003,0x2000,0xe002);
    seq(tick+24,0x2001,0xbc02,0x4708);
    h(spawn,0xb500);bl(spawn+2,half);seq(spawn+6,0x0400,0x0c00);bl(spawn+10,varGet);
    seq(spawn+14,0x0600,0x0e00);lit(spawn+18,1,spawn+36,ramSave);
    seq(spawn+20,0x680a,0x7951,0x7912);bl(spawn+26,spawnByMap);seq(spawn+30,0x2000,0xbc02,0x4708);
    seq(varGet,0xb510,0x0400,0x0c04,0x1c20);bl(varGet+8,varPtr);
    seq(varGet+12,0x2800,0xd001,0x8800,0xe000,0x1c20,0xbc10,0xbc02,0x4708);
    seq(varPtr,0xb570,0x0400,0x0c04,0x1c26);lit(varPtr+8,0,varPtr+20,0x3fff);
    seq(varPtr+10,0x4284,0xd804,0x2000);b(varPtr+16,varPtr+36);seq(varPtr+36,0xbc70,0xbc02,0x4708);
    seq(spawnByMap,0xb5f0,0xb082,0x0600,0x0e00,0x0609,0x0e0f,0x0612,0x0e16,0x1c39,0x1c32);
    bl(spawnByMap+20,lookup);seq(spawnByMap+24,0x1c05,0x2d00,0xd013,0x466c,0x3406,0xa801,0x1c21);
    bl(spawnByMap+38,bx1);seq(spawnByMap+42,0xa801,0x2100,0x5e43,0x2100,0x5e60,0x9000,0x1c28,0x1c39,0x1c32);
    bl(spawnByMap+60,bx1);seq(spawnByMap+64,0x0600,0x0e00,0xe000,0x2010,0xb002,0xbcf0,0xbc02,0x4708);
    seq(lookup,0xb510,0x0600,0x0e04,0x0609,0x0e0b,0x0612,0x0e12);lit(lookup+14,0,lookup+48,ramSave);
    seq(lookup+16,0x6801,0x2005,0x5608,0x4298,0xd10e,0x2004,0x5608,0x4290,0xd10a,0x208e,0x0100,0x1809);
    lit(lookup+40,0,lookup+52,ramHeader);seq(lookup+42,0x6840,0xe00a);seq(lookup+56,0x1c10,0x1c19);bl(lookup+60,bx1);
    seq(lookup+64,0x6840,0x6841,0x7802,0x1c20);bl(lookup+72,find);seq(lookup+76,0xbc10,0xbc02,0x4708);
    seq(find,0xb530,0x1c0d,0x0600,0x0e04,0x0612,0x0e12,0x2100,0x4291,0xd20d,
        0x0048,0x1840,0x00c0,0x1943,0x7818,0x42a0,0xd101,0x1c18,0xe005,
        0x1c48,0x0600,0x0e01,0x4291,0xd3f1,0x2000,0xbc30,0xbc02,0x4708);
    h(applyBody,0x4770);h(waitBody,0x4770);
    for(const [i,q] of [[opDelay,delay],[opSpawn,spawn],[opApply,applyBody],[opWait,waitBody]])w(interp+4*i,ROM+q+1);
    r.set([opApply,255,0,0,0,0,0,opWait,0,0,opDelay,0,0,opSpawn,0,0,0xfe],apply);
    w(apply+3,ROM+source+90);h(apply+11,70+id);h(apply+14,local);
    r[source+8]=opDelay;
    r[events]=2;r[events+2]=2;w(events+4,ROM+objectRange);w(events+12,ROM+coords);
    r[objectRange]=2;r[objectRange+24]=local;
    w(coordinateRow,0x000a000b);w(coordinateRow+4,3);w(coordinateRow+8,0);w(coordinateRow+12,ROM+source);
    const owner={coordinateConsumers:true,coordinateRoots:new Set([ROM+source]),
        coordinates:new Map([[ROM+coordinateRow,[0x000a000b,3,0,ROM+source]]]),
        events:new Map([[ROM+events,{counts:[2,0,2,0],pointers:[ROM+objectRange,0,ROM+coords,0]}]]),
        objectRows:new Map([[ROM+objectRange,{localId:2}],[ROM+objectRange+24,{localId:local}]])};
    const previous={kind:"offline-structure-only",object:{id:255},
        apply:{address:ROM+apply,handler:ROM+applyBody+1},wait:{address:ROM+wait,handler:ROM+waitBody+1},
        readers:{half:ROM+half},movement:{role:"single-native-effect-action-then-terminal",start:ROM+source+90}};
    const row={previous,priorDelay:{kind:"wait-frames",offset:ROM+source+8,opcode:opDelay,target:ROM+delay+1},
        runner:ROM+run,base:ROM+interp,end:ROM+end,coordinateRoot:ROM+source};
    r.readUInt8=function(p){
        assert(p!==apply+16&&p!==source+90,"unowned resource or future narrative read");
        return Buffer.prototype.readUInt8.call(this,p);
    };
    const [p]=discover(r,[row],[owner]);
    assert(p);assert.equal(p.frontier,ROM+apply+16);assert.equal(p.predecessor,ROM+wait);
    assert.deepEqual(p.records.map(x=>[x.kind,x.operands]),[["wait-frames",[70+id]],["spawn-map-object",[local]]]);
    assert.deepEqual(p.targets,[ROM+delay+1,ROM+tick+1,ROM+spawn+1]);
    assert.deepEqual(p.owner,{events:ROM+events,coordinateRow:ROM+coordinateRow,objectRow:ROM+objectRange+24,id:local});
    for(const world of [[],[{...owner,coordinateConsumers:false}],[{...owner,objectRows:new Map()}],
        [{...owner,coordinateRoots:new Set([ROM+source+1])}],[owner,owner]]){
        assert.deepEqual(discover(r,[row],world),[]);
    }
    for(const [at,v,n=2] of [
        [objectRange+24,local+1,1],[events,1,1],[coordinateRow+12,ROM+source+1,4],
        [apply+14,255],[apply+14,local+1],[delay+28,timer+2,4],[tick+6,0x3001],
        [spawn+22,0x7991],[varPtr+20,local-1,4],[varGet+20,0x1c28],[lookup+48,ramSave+4,4],
        [lookup+32,0xd00a],[find+22,0x0080],[find+44,0xd3f2],[spawnByMap+70,0x200f]
    ]){
        const bad=Buffer.from(r);
        if(n===4)bad.writeUInt32LE(v,at);else if(n===2)bad.writeUInt16LE(v,at);else bad[at]=v;
        assert.deepEqual(discover(bad,[row],[owner]),[],"unexpected spawn proof after mutation "+at.toString(16));
    }
}
console.log("PASS two relocated map-owned spawn corridors, 40 malformed controls, no actor resource or narrative grants");
