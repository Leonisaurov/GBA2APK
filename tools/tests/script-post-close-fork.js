"use strict";
const assert=require("node:assert/strict"),{discover}=require("../script-post-close-fork");
const ROM=0x08000000;
for(const [rel,op,actor] of [[0,11,3],[0x200,55,44]]){
    const r=Buffer.alloc(0x4100),p=n=>ROM+rel+n;
    const b=(a,v)=>r.writeUInt8(v,a-ROM),h=(a,v)=>r.writeUInt16LE(v,a-ROM),w=(a,v)=>r.writeUInt32LE(v,a-ROM);
    const base=p(0x100),end=base+128+4*op,runner=p(0x440),table=p(0x1390),half=p(0x1310),word=p(0x1340);
    const [cmp,call,apply,wait,ret,closeOp,delayOp]=Array.from({length:7},(_,i)=>op+i);
    const [ct,ft,at,wt,rt,xt,dt]=Array.from({length:7},(_,i)=>p(0x1000+0x60*i)|1);
    [ct,ft,at,wt,rt,xt,dt].forEach((v,i)=>w(base+4*(op+i),v));
    r.set([1,0,0,0,1,0,0,0,1,1,1,0,0,1,1,1,0,1],table-ROM);
    const prior=p(0x620),next=p(0x720),offset=next-4;
    const olds=[p(0x780),p(0x7a0)],kids=[p(0x7c1),p(0x7d3)],motions=[0x810,0x820,0x830,0x840].map(p);
    function pairs(a,both){
        for(let i=0;i<2;i++){
            const q=a+11*i;b(q,cmp);h(q+1,0x4008);h(q+3,i);b(q+5,call);b(q+6,1);w(q+7,both[i]);
        }
    }
    pairs(prior,olds);pairs(next,kids);
    const priorChildren=olds.map((a,i)=>{
        b(a,apply);h(a+1,actor);w(a+3,p(0x870+0x20*i));b(a+7,wait);h(a+8,0);b(a+10,ret);
        return {start:a,wait:a+7,returnAt:a+10,returnTarget:rt,actor};
    });
    kids.forEach((a,i)=>{
        b(a,apply);h(a+1,actor);w(a+3,motions[2*i]);b(a+7,apply);h(a+8,255);w(a+10,motions[2*i+1]);
        b(a+14,wait);h(a+15,0);b(a+17,ret);
    });
    b(offset,closeOp);b(offset+1,delayOp);h(offset+2,32);
    const shared={base,end,runner};
    const close={...shared,offset,frontier:next,records:[
        {offset,opcode:closeOp,target:xt,kind:"close-message"},
        {offset:offset+1,opcode:delayOp,target:dt,kind:"wait-frames"}]};
    const fork={...shared,offset:prior,frontier:prior+22,readers:{half,word},table,targets:[ct,ft],
        branchReader:ft+5,predicateReader:ft+31,children:priorChildren,
        records:[0,5,11,16].map((d,i)=>({offset:prior+d,opcode:i%2?call:cmp,target:i%2?ft:ct}))};
    const movement={kind:"offline-structure-only",apply:{handler:at},wait:{handler:wt}};
    const opts={close,fork,movement};
    r.readUInt8=function(q){assert(q!==next+22-ROM&&!motions.includes(q+ROM),"unowned frontier/movement read");
        return Buffer.prototype.readUInt8.call(this,q);};
    const res=discover(r,opts);
    assert(res);assert.equal(res.frontier,next+22);assert.equal(res.records.length,4);
    assert.deepEqual(res.records.map(x=>x.operands),[[0x4008,0],[1,kids[0]],[0x4008,1],[1,kids[1]]]);
    assert.deepEqual(res.children.flatMap(x=>x.applies.map(a=>[a.actor,a.motion])),
        [[actor,motions[0]],[255,motions[1]],[actor,motions[2]],[255,motions[3]]]);
    for(const [a,v,n] of [[offset,255,1],[offset+1,255,1],[next,255,1],[next+5,255,1],[next+6,0,1],
        [next+17,0,1],[next+1,0x9000,2],[next+14,0,2],[next+18,kids[0]+1,4],[next+18,olds[1],4],
        [kids[0]+1,actor+1,2],[kids[0]+8,254,2],[kids[1]+15,1,2],[kids[1]+17,255,1],
        [kids[0]+3,table,4],[kids[1]+3,motions[1],4],[kids[1]+10,kids[0],4],
        [prior+6,4,1],[table+4,0,1],[base+4*cmp,ct+2,4],[olds[1]+10,255,1]]){
        const copy=Buffer.from(r);copy.writeUIntLE(v,a-ROM,n);assert.equal(discover(copy,opts),null);
    }
    assert.equal(discover(r,{...opts,close:{...close,frontier:next+1}}),null);
    assert.equal(discover(r,{...opts,fork:{...fork,branchReader:ft+7}}),null);
}
console.log("PASS two relocated post-close forks, 46 negatives; no child execution or movement grant");
