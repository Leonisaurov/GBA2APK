"use strict";
const a=require("node:assert/strict"),{discover,linkedRecords}=require("../script-compact-message");
const ROM=0x08000000;
for(const [rel,op,sel] of [[0,80,2],[0x300,190,5]]){
    const r=Buffer.alloc(0x4200);
    const p=n=>ROM+n+rel,b=(p,v)=>r.writeUInt8(v,p-ROM),w=(p,v)=>r.writeUInt32LE(v,p-ROM);
    const base=p(0x100),end=base+0x400,runner=p(0x600),offset=p(0x805),parent=offset+3,child=p(0xa01),
        source=p(0xb70),first=p(0xc00),last=first+32,cart=first+4*sel;
    const [load,call,msg,busy,button,ret,delay]=["literal-word","standard","message","message-wait","button-wait","return","wait-frames"].map(
        (kind,i)=>({kind,opcode:op+i,target:p(0x1000+i*0x100)|1,params:[[1,4],[1],[4],[],[],[],[2]][i]}));
    busy.nativeYield={tag:p(0x2000)|1,width:26};
    button.nativeYield={tag:p(0x2100)|1,width:164,contextSlot:0x02000600};
    const all=[load,call,msg,busy,button,ret,delay];
    all.forEach(x=>w(base+4*x.opcode,x.target));
    b(offset,delay.opcode);b(parent,load.opcode);b(parent+1,0);w(parent+2,source);
    b(parent+6,call.opcode);b(parent+7,sel);b(parent+8,0xff);
    b(child,msg.opcode);w(child+1,0);b(child+5,busy.opcode);b(child+6,button.opcode);b(child+7,ret.opcode);
    w(cart,child);
    const catalog={kinds:new Map(all.slice(0,5).map(x=>[x.opcode,x])),
        opcodes:new Map([[ret.opcode,ret]]),stds:new Map([[call.opcode,{first,end:last,at:call.target-ROM-1+24}]])};
    const wait={base,end,runner,offset,frontier:parent,records:[{...delay,offset}]};
    const opts={catalog,wait},project=()=>discover(r,opts),res=project();
    a.ok(res);a.equal(res.parent,parent);a.equal(res.continuation,parent+8);a.equal(res.source,source);
    a.equal(res.childCursor,child+5);a.equal(res.buttonReturnCursor,child+7);a.equal(res.cart,cart);
    a.equal(res.standardSite,call.target-1+24);
    a.deepEqual(res.records.map(x=>x.kind),all.slice(0,6).map(x=>x.kind));
    a.deepEqual(res.records.map(x=>x.operands),[[0,source],[sel],[0],[],[],[]]);
    a.deepEqual(res.records.map(x=>x.offset),[parent,parent+6,child,child+5,child+6,child+7]);
    for(const [at,next,size] of [[offset,255,1],[parent,255,1],[parent+1,1,1],
        [parent+2,child,4],[parent+2,base,4],[parent+2,cart,4],[parent+2,0,4],
        [parent+6,255,1],[parent+7,0xff,1],[cart,parent,4],[cart,base,4],[cart,source,4],
        [child,255,1],[child+1,1,4],[child+5,button.opcode,1],[child+6,busy.opcode,1],
        [child+7,255,1],...all.map(x=>[base+4*x.opcode,x.target+2,4])]){
        const old=r.readUIntLE(at-ROM,size);r.writeUIntLE(next,at-ROM,size);
        a.equal(project(),null);r.writeUIntLE(old,at-ROM,size);
    }
    a.equal(discover(r,{catalog,wait:{...wait,frontier:parent+1}}),null);
    a.equal(discover(r,{catalog,wait:{...wait,records:[]}}),null);
    for(const item of [busy,button]){
        const nativeYield=item.nativeYield;
        delete item.nativeYield;a.equal(project(),null);
        item.nativeYield={...nativeYield,width:nativeYield.width-2};a.equal(project(),null);
        item.nativeYield=nativeYield;
    }
    const old=r.readUInt8(parent+8-ROM);b(parent+8,0xa7);a.deepEqual(project(),res);b(parent+8,old);
    const choice={},prev={...wait,choice,hide:{answer:1},
        records:[{...wait.records[0],kind:"remove-selected-starter-object",operands:[0]}]};
    const removed={kind:"starter-post-remove-custody",remove:prev,choice,offset:parent};
    a.deepEqual(discover(r,{catalog,removed}),res);
    a.equal(discover(r,{catalog,wait,removed}),null);
    a.equal(discover(r,{catalog,removed:{...removed,choice:{}}}),null);
    a.equal(discover(r,{catalog,removed:{...removed,offset:parent+1}}),null);
    a.equal(discover(r,{catalog,removed:{...removed,remove:{...prev,hide:{answer:0}}}}),null);
    a.equal(discover(r,{catalog,removed:{...removed,remove:{...prev,records:[{...prev.records[0],operands:[1]}]}}}),null);
    const musicAt=parent-4,firstMusic={offset:musicAt,kind:"set-map-music-override",opcode:op+7,
        target:p(0x1800)|1,params:[2],operands:[0]},lastMusic={offset:parent-1,
        kind:"resume-native-map-music",opcode:op+8,target:p(0x1900)|1,params:[],operands:[]};
    for(const x of [firstMusic,lastMusic]){b(x.offset,x.opcode);w(base+4*x.opcode,x.target);}
    b(musicAt+1,0);b(musicAt+2,0);
    const after={base,end,runner,frontier:parent,records:[firstMusic,lastMusic]};
    a.deepEqual(discover(r,{catalog,after}),res);
    a.equal(discover(r,{catalog,wait,after}),null);
    a.equal(discover(r,{catalog,after:{...after,records:[{...firstMusic,operands:[1]},lastMusic]}}),null);
    a.equal(discover(r,{catalog,after:{...after,records:[firstMusic,{...lastMusic,params:[2]}]}}),null);
    a.equal(discover(r,{catalog,after:{...after,records:[{...firstMusic,target:firstMusic.target+2},lastMusic]}}),null);

    const approach=Buffer.from(r),aAt=parent-10,wAt=parent-3,rPtr=p(0x2200);
    const ar={kind:"apply-lifecycle-followup",offset:aAt,opcode:op+9,target:p(0x2000)|1,params:[2,4],operands:[9,rPtr]};
    const wr={kind:"wait-lifecycle-followup",offset:wAt,opcode:op+10,target:p(0x2100)|1,params:[2],operands:[0]};
    for(const x of [ar,wr]){approach.writeUInt8(x.opcode,x.offset-ROM);approach.writeUInt32LE(x.target,base+4*x.opcode-ROM);}
    approach.writeUInt16LE(9,aAt+1-ROM);approach.writeUInt32LE(rPtr,aAt+3-ROM);approach.writeUInt16LE(0,wAt+1-ROM);
    const movement={base,end,runner,offset:aAt,frontier:parent,records:[ar,wr]};
    a.deepEqual(discover(approach,{catalog,movement}),res);
    a.equal(discover(approach,{catalog,movement:{...movement,records:[{...ar,operands:[8,rPtr]},wr]}}),null);
    const sequel=Buffer.from(r),second=parent+8,newText=source+128;
    sequel.copy(sequel,second-ROM,parent-ROM,parent+8-ROM);
    sequel.writeUInt32LE(newText,second+2-ROM);
    const next=discover(sequel,{catalog,previousMessage:res});
    a.ok(next);a.equal(next.parent,second);a.equal(next.source,newText);a.equal(next.child,child);
    const tail={base,end,runner,offset:next.continuation,records:[{offset:next.continuation,kind:"end"}]};
    a.equal(linkedRecords(res,next,tail).length,9);
    a.equal(linkedRecords(res,next,{...tail,offset:tail.offset+1}),null);
    a.equal(linkedRecords(res,{...next,records:next.records.map((x,i)=>i===2?{...x,operands:[1]}:x)},tail),null);
    a.equal(linkedRecords(res,next,{...tail,records:[...tail.records,res.records[0]]}),null);
    a.equal(discover(sequel,{catalog,previousMessage:{...res,childCursor:child+1}}),null);
    sequel[second+1-ROM]=1;
    a.equal(discover(sequel,{catalog,previousMessage:res}),null);

}
console.log("PASS 2 relocated compact message receipts, slot/handler/overlap/two waits, and no continuation grant");

const records=require("../script-records"),base=ROM+0x100,end=base+0x200;
const child={offset:ROM+0x801,opcode:1,target:ROM+0x2101,params:[2],operands:[123]};
const parent={offset:ROM+0x701,opcode:2,target:ROM+0x2201,params:[1],operands:[11]};
const candidate={base,end,records:[parent,child]};
const make=()=>{
    const plan={bytes:new Map(),callbacks:new Map(),provedBytes:new Set(),provedHandlers:new Set()};
    a.equal(records.admitStagedEffects(plan,{base,end,records:[child]}),true);
    return plan;
};
let p=make();
a.equal(records.admitAdditionalEffects(p,candidate),true);
a.equal(p.bytes.get(parent.offset+1),11);
a.equal(p.bytes.get(child.offset+1),123);
for(const corrupt of [x=>x.bytes.delete(child.offset+1),x=>x.bytes.set(child.offset+2,1),
    x=>x.callbacks.set(base+4*child.opcode,child.target+2)]){
    p=make();corrupt(p);
    a.equal(records.admitAdditionalEffects(p,candidate),false);
    a.equal(p.bytes.has(parent.offset),false);
}
p=make();
a.equal(records.admitAdditionalEffects(p,{base,end,records:[parent,child,child]}),false);
a.equal(p.bytes.has(parent.offset),false);

p=make();
a.equal(records.ownsUnscopedEffects(p,{base,end,records:[child]}),true);
p.byteOwners=new Map([[child.offset+1,0]]);
a.equal(records.ownsUnscopedEffects(p,{base,end,records:[child]}),false);
p=make();p.bytes.set(child.offset+1,child.operands[0]+1);
a.equal(records.ownsUnscopedEffects(p,{base,end,records:[child]}),false);
