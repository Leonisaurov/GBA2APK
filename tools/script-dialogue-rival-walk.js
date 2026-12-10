"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;

function discover(rom,{close,compact,priorClose,continuation,previous}={},isProtected){
    if(!close||!compact||!priorClose||continuation?.walks?.length!==2||
        previous?.kind!=="offline-structure-only"||typeof isProtected!=="function")return null;
    const prior=continuation.walks[1],old=prior.stream,{base,end,runner,frontier:offset}=close;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),b=p=>rom.readUInt8(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,ops)=>!(p&1)&&fit(p,2*ops.length)&&ops.every((x,i)=>x===null||h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const rec=(p,r)=>r?.offset===p&&r.opcode===b(p)&&r.target===target(p)&&(r.target&1);
    if(![compact,priorClose,prior].every(x=>x.base===base&&x.end===end&&x.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||!fit(close.offset,14)||offset!==close.offset+4||
        !fit(priorClose.offset,4)||priorClose.frontier!==priorClose.offset+4||priorClose.frontier!==compact.parent||
        close.parent!==compact.parent||close.offset!==compact.continuation||close.offset!==compact.parent+8||
        close.records?.length!==2||priorClose.records?.length!==2||
        !close.records.every((q,i)=>q.kind===(i===0?"close-message":"wait-frames")&&rec(close.offset+i,q)&&
            rec(priorClose.offset+i,priorClose.records[i])&&priorClose.records[i].target===q.target&&
            priorClose.records[i].kind===q.kind)||
        close.records[1].operands?.[0]!==h(close.offset+2)||priorClose.records[1].operands?.[0]!==h(priorClose.offset+2)||
        !(close.targets?.[2]&1)||close.targets[2]!==priorClose.targets?.[2]||
        !fit(close.targets[2]-1,30)||!old||old.kind!=="offline-paired-movement-shape"||
        old.task!==previous.task||old.action?.dispatcher!==previous.action?.dispatcher||
        old.action?.handlers?.length!==1||!fit(prior.offset,10)||prior.frontier!==prior.offset+10||
        !rec(prior.offset,prior.records?.[0])||!rec(prior.offset+7,prior.records?.[1])||
        target(prior.offset)!==previous.apply?.handler||target(prior.offset+7)!==previous.wait?.handler||
        target(offset)!==previous.apply.handler||target(offset+7)!==previous.wait.handler||
        !fit(old.movement?.start,old.movement?.end-old.movement?.start)||w(prior.offset+3)!==old.movement.start||
        h(prior.offset+8)!==0||h(offset+8)!==0||isProtected(offset,10)!==false)return null;
    const id=old.object?.id,owner=old.owner,source=w(offset+3),
        ad=old.action.dispatcher,known=old.action.handlers[0],bank=lit(ad+4,2);
    if(!Number.isInteger(id)||id<1||id>254||owner?.id!==id||owner.kind!==2||
        !fit(owner.header,28)||!fit(owner.events,20)||!fit(owner.objectRow,24)||
        w(owner.header+4)!==owner.events||b(owner.objectRow)!==id||
        h(prior.offset+1)!==id||h(offset+1)!==id||known.kind!=="counted-tail"||
        old.object.arena!==previous.object?.arena||old.object.resolver!==previous.object?.resolver||
        !bank||(bank.value&3)||!fit(bank.value,4)||!fit(source,2)||!fit(known.cell,4)||
        known.cell!==bank.value+4*known.action||w(known.cell)!==known.row||!fit(known.row,12)||
        known.entries?.length!==3||!known.entries.every((v,i)=>(v&1)&&fit(v-1,2)&&w(known.row+i*4)===v)||
        !Number.isInteger(known.direction)||known.direction<1||known.direction>4||!(previous.wait.continuation&1))return null;
    const action=b(source),cell=bank.value+4*action;
    if(!fit(cell,4)||action===0xfe||cell===known.cell)return null;
    const row=w(cell);
    if((row&3)||!fit(row,12)||row===known.row)return null;
    const entries=[w(row),w(row+4),w(row+8)],a=entries[0]-1,k=entries[1]-1;
    if(entries[1]!==known.entries[1]||entries[2]!==known.entries[2]||k!==known.tick||
        !eq(a,[0xb530,0xb081,0x1c04,0x1c0d,0x2000|known.direction])||
        !eq(a+14,[0x1c03,0x061b,0x0e1b])||
        !fit(a+20,2)||(h(a+20)&0xff00)!==0x2000||
        !eq(a+22,[0x9000,0x1c20,0x1c29,0x2200|known.direction])||
        bl(a+30)!==known.init||!fit(known.init,72)||
        !eq(a+34,[0x1c20,0x1c29])||bl(a+38)!==k||
        !eq(a+42,[0x0600,0x0e00,0xb001,0xbc30,0xbc02,0x4708]))return null;
    const duration=h(a+20)&255,lookup=bl(a+10),lut=lit(lookup+4,1);
    if(duration<1||duration>32||lookup===known.directionLookup||
        !eq(lookup,[0x0600,0x0e00,null,0x1840,0x7800,0x4770])||
        !eq(known.directionLookup,[0x0600,0x0e00,null,0x1840,0x7800,0x4770])||
        !lut||!fit(lut.value,known.direction+1))return null;
    const address=lut.value+known.direction;
    let count=1;
    while(count<8&&fit(source+count,1)&&b(source+count)===action)count++;
    if(count===8||!fit(source,count+1)||b(source+count)!==0xfe||
        isProtected(source,count+1)!==false||isProtected(address,1)!==false)return null;
    const spans=[[base,end-base],[runner-16,136],[close.offset,14],[priorClose.offset,4],
        [compact.parent,8],[compact.child,8],[compact.source,1],[old.movement.start,old.movement.end-old.movement.start],
        [owner.header,28],[owner.events,20],[owner.objectRow,24],[ad,32],[cell,4],[row,12],[a,54],[k,40],
        [entries[2]-1,14],[known.init,72],[lookup,12],[lut.at,4],[known.cell,4],[known.row,12]];
    if(spans.some(([q,n])=>over(source,count+1,q,n)||over(address,1,q,n))||over(source,count+1,lut.value,known.direction+1))return null;
    const movement={start:source,end:source+count+1,count,bytes:Array(count).fill(action).concat(0xfe),
        role:"bounded-paired-walk-then-terminal"};
    const stream={...old,apply:offset,wait:offset+7,movement,action:{dispatcher:ad,handlers:[
        {kind:"counted-tail",action,cell,row,entries,init:known.init,tick:k,direction:known.direction,directionLookup:lookup}]}};
    const record=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    return {base,end,runner,offset,frontier:offset+10,stream,
        records:[record(offset,"apply-lifecycle-followup",[2,4],[id,source]),record(offset+7,"wait-lifecycle-followup",[2],[0])],
        targets:[...new Set([target(offset),target(offset+7),previous.wait.continuation,...entries,known.init|1,lookup|1])],
        lookup:{site:lookup+8,table:lut.value,index:known.direction,address,value:b(address),link:(a+14)|1}};
}

function lookupBody(p){
    const hx=n=>"0x"+n.toString(16);
    return "R[0]=(R[0]=="+hx(p.address)+"&&R[1]=="+hx(p.table)+"&&R[14]=="+hx(p.link)+
        ")?g.readProvedCartByte(R[0],"+p.value+"):g.rb(R[0]);";
}
module.exports={discover,lookupBody};
