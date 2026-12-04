"use strict";
const a=require("node:assert/strict"),{discover}=require("../script-compact-message");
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
}
console.log("PASS 2 relocated compact message receipts, slot/handler/overlap/two waits, and no continuation grant");
