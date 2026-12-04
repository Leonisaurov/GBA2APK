"use strict";
const z=require("node:assert/strict"),{discover,lookupBody}=require("../script-dialogue-rival-walk"),ROM=0x08000000;
for(const [d,op,id,direction,length] of [[0,30,8,2,2],[0xa00,70,51,4,3]]){
    const r=Buffer.alloc(0x8000),p=n=>ROM+d+n,
        b=(a,v)=>r.writeUInt8(v,a-ROM),h=(a,v)=>r.writeUInt16LE(v,a-ROM),w=(a,v)=>r.writeUInt32LE(v,a-ROM),
        o=(a,...v)=>v.forEach((x,i)=>h(a+2*i,x)),
        bl=(a,q)=>{const x=q-a-4;o(a,0xf000|(x>>12&2047),0xf800|(x>>1&2047));},
        lit=(a,i,c,v)=>{const x=c-((a+4)&~3);z(x>=0&&x<1024&&!(x&3));h(a,0x4800|(i<<8)|(x>>2));w(c,v);};
    const base=p(0x100),end=base+0x240,runner=p(0x400),closeFn=p(0x600),delay=p(0x680),tickTimer=p(0x700),
        apply=p(0x780),wait=p(0x800),waitTick=p(0x880),ad=p(0x900),bank=p(0xa00),oldRow=p(0xb00),row=p(0xb40),
        a=p(0xc00),oldStart=p(0xc80),k=p(0xd00),cleanup=p(0xd80),init=p(0xe00),
        leaf=p(0xf00),oldLeaf=p(0xf40),table=p(0xfc0),oldTable=p(0xfd0),oldPath=p(0x1000),path=p(0x1040),
        prior=p(0x1200),priorCloseAt=p(0x1240),parent=priorCloseAt+4,closeAt=parent+8,next=closeAt+4,
        child=p(0x1300),text=p(0x1400),header=p(0x1500),events=p(0x1600),objectRow=p(0x1700),
        priorSelector=21,selector=18;
    const natives=[closeFn,delay,apply,wait];natives.forEach((x,i)=>w(base+4*(op+i),x|1));
    const rec=(a,i,kind)=>{b(a,op+i);return {offset:a,opcode:op+i,target:natives[i]|1,kind};};
    const common={base,end,runner};
    function closeFrom(offset,parent,n){h(offset+2,n);return {...common,parent,offset,frontier:offset+4,targets:[closeFn|1,delay|1,tickTimer|1],
        records:[rec(offset,0,"close-message"),{...rec(offset+1,1,"wait-frames"),operands:[n]}]};}
    const priorClose=closeFrom(priorCloseAt,priorCloseAt-8,50),close=closeFrom(closeAt,parent,60),
        compact={...common,parent,continuation:closeAt,child,source:text};
    const claim=(a,sel,q)=>{h(a+1,id);w(a+3,q);h(a+8,0);b(q,sel);
        return {...common,offset:a,frontier:a+10,records:[rec(a,2,"apply-lifecycle-followup"),rec(a+7,3,"wait-lifecycle-followup")]};};
    const older=claim(prior,priorSelector,oldPath),after=claim(next,selector,path);
    for(let i=1;i<length;i++)b(path+i,selector);b(path+length,0xfe);b(oldPath+1,0xfe);
    lit(ad+4,2,ad+36,bank);
    w(bank+4*priorSelector,oldRow);w(bank+4*selector,row);
    [oldStart,k,cleanup].forEach((x,i)=>w(oldRow+4*i,x|1));[a,k,cleanup].forEach((x,i)=>w(row+4*i,x|1));
    o(a,0xb530,0xb081,0x1c04,0x1c0d,0x2000|direction);bl(a+10,leaf);o(a+14,0x1c03,0x061b,0x0e1b,0x2010,
        0x9000,0x1c20,0x1c29,0x2200|direction);bl(a+30,init);o(a+34,0x1c20,0x1c29);bl(a+38,k);
    o(a+42,0x0600,0x0e00,0xb001,0xbc30,0xbc02,0x4708);
    for(const [l,t] of [[leaf,table],[oldLeaf,oldTable]]){
        o(l,0x0600,0x0e00,0,0x1840,0x7800,0x4770);lit(l+4,1,l+16,t);
    }
    b(table+direction,0x51);w(header+4,events);b(objectRow,id);
    const task={},object={arena:0x02005000,resolver:p(0x1800),id},
        known={kind:"counted-tail",action:priorSelector,cell:bank+4*priorSelector,row:oldRow,
            entries:[oldStart|1,k|1,cleanup|1],init,tick:k,direction,directionLookup:oldLeaf};
    older.stream={kind:"offline-paired-movement-shape",task,object,owner:{kind:2,id,header,events,objectRow},
        movement:{start:oldPath,end:oldPath+2},action:{dispatcher:ad,handlers:[known]}};
    const previous={kind:"offline-structure-only",task,object,action:{dispatcher:ad},apply:{handler:apply|1},
        wait:{handler:wait|1,continuation:waitTick|1}},
        opts={close,compact,priorClose,continuation:{walks:[{},older]},previous};
    r.readUInt8=function(q){z(![after.frontier-ROM,text-ROM].includes(q),"out-of-scope next opcode/text");
        return Buffer.prototype.readUInt8.call(this,q);};
    const result=discover(r,opts,()=>false);z(result);z.equal(result.frontier,after.frontier);
    z.deepEqual(result.records.map(x=>x.operands),[[id,path],[0]]);
    z.deepEqual(result.lookup,{site:leaf+8,table,index:direction,address:table+direction,value:0x51,link:(a+14)|1});
    z.deepEqual(result.stream.movement.bytes,Array(length).fill(selector).concat(0xfe));
    const code=new Function("R","g",lookupBody(result.lookup));
    const execute=(addr,base,link)=>{const R={0:addr,1:base,14:link};code(R,{readProvedCartByte:(p,v)=>v,rb:()=>0x37});return R[0];};
    z.equal(execute(table+direction,table,(a+14)|1),0x51);
    z.equal(execute(table+direction+1,table,(a+14)|1),0x37);
    z.equal(execute(table+direction,table+1,(a+14)|1),0x37);
    z.equal(execute(table+direction,table,(a+16)|1),0x37);
    for(const [x,v,n=2] of [[closeAt+2,99],[closeAt+1,op+2,1],[next+1,id+1],[next+8,1],[next+3,oldPath,4],
        [a+20,0x2040],[a+28,0x2200],[a+30,0],[a+38,0],[row+4,(k+2)|1,4],
        [leaf+8,0x7801],[leaf+16,path,4],[path+1,priorSelector,1],[path+length,selector,1],[objectRow,255,1]]){
        const bad=Buffer.from(r);bad.writeUIntLE(v,x-ROM,n);z.equal(discover(bad,opts,()=>false),null);
    }
    z.equal(discover(r,opts,x=>x===path),null);
    z.equal(discover(r,opts,x=>x===table+direction),null);
}
console.log("PASS two relocated contrastive rival paths, 34 negatives and exact native-table fallback");
