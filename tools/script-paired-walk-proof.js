"use strict";
// Offline witness only. The original dispatcher and scheduler retain
// command order, object binding and the shared wait on the last queued ID.
const ROM=0x08000000;
const over=(a,n,b,m)=>a<b+m&&b<a+n;
function prove(rom,request,isProtected){
    return provePair(rom,request,isProtected,false);
}
function provePostDoor(rom,{door,priorMap,previous}={},isProtected){
    if(!door?.child||!Number.isInteger(door.frontier))return null;
    return provePair(rom,{child:door.child,priorMap,previous,door},isProtected,true);
}
function provePair(rom,{child,priorMap,previous,door}={},isProtected,postDoor){

    if(!child||typeof isProtected!=="function"||priorMap?.kind!=="offline-map-movement-shape"||
        previous?.kind!=="offline-structure-only")return null;
    const {start,wait,returnAt,returnTarget}=child,{base,end,runner,owner}=priorMap,
        map=priorMap.object,player=previous.object,task=previous.task,ad=previous.action?.dispatcher;
    const fit=(a,n)=>Number.isInteger(a)&&Number.isInteger(n)&&n>0&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const b=a=>rom.readUInt8(a-ROM),h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM);
    const eq=(a,v)=>!(a&1)&&fit(a,2*v.length)&&v.every((x,i)=>h(a+i*2)===x);
    const bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    const lit=(a,j)=>{
        if(!fit(a,2)||(h(a)&0xff00)!==(0x4800|j<<8))return -1;
        const p=((a+4)&~3)+4*(h(a)&255);
        return fit(p,4)?w(p):-1;
    };
    const span=postDoor?17:18,frontier=start+span;
    if(!fit(start,span)||wait!==start+14||(!postDoor&&returnAt!==start+17)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||!priorMap.movement||!previous.movement||!map||!player||!task||map.id<1||map.id>254||player.id!==255||
        owner?.id!==map.id||!fit(owner.objectRow,24)||b(owner.objectRow)!==map.id||
        !fit(owner.events,20)||!fit(owner.coordinateRow,16)||
        map.arena!==player.arena||map.resolver!==player.resolver||map.highResolver!==player.highResolver||
        map.slots!==16||player.slots!==16||map.stride!==36||player.stride!==36||
        task!==priorMap.task||ad!==priorMap.action?.dispatcher||
        h(start+1)!==map.id||h(start+8)!==player.id||h(wait+1)!==0||
        isProtected(start,span)!==false)return null;
    const cellAt=op=>base+4*op;
    const target=p=>cellAt(b(p))<end?w(cellAt(b(p))):-1;
    if(b(start)!==b(start+7)||target(start)!==previous.apply?.handler||!(target(start)&1)||
        target(wait)!==previous.wait?.handler||!(target(wait)&1))return null;
    const priorNative=[];
    if(postDoor){
        if(door.base!==base||door.end!==end||door.runner!==runner||door.frontier!==door.offset+6||
            !fit(door.offset,6)||!fit(frontier,1)||door.records?.length!==2||
            start!==door.frontier||child.continuation!==frontier||child.applies?.length!==2||
            child.applies.some((x,i)=>x.address!==start+7*i||x.actor!==(i?player.id:map.id)||
                x.motion!==w(start+7*i+3)))return null;
        const [opening,yielding]=door.records;
        if(opening?.kind!=="animated-door-open"||yielding?.kind!=="animated-door-wait"||
            opening.offset!==door.offset||yielding.offset!==start-1||
            opening.opcode!==b(opening.offset)||yielding.opcode!==b(yielding.offset)||
            opening.target!==target(opening.offset)||yielding.target!==target(yielding.offset)||
            opening.target===yielding.target||!(opening.target&1)||!(yielding.target&1)||
            opening.params?.length!==2||opening.params.some(x=>x!==2)||yielding.params?.length!==0||
            opening.operands?.length!==2||opening.operands[0]!==h(opening.offset+1)||
            opening.operands[1]!==h(opening.offset+3)||yielding.operands?.length!==0)return null;
        priorNative.push([door.offset,6],[frontier,1]);
    }else{
        if(target(returnAt)!==returnTarget||!(returnTarget&1))return null;
        const ret=returnTarget-1,pop=bl(ret+2),peek=bl(pop+4);
        if(!eq(ret,[0xb500])||!eq(ret+6,[0x2000,0xbc02,0x4708])||
        !eq(pop,[0xb510,0x1c04])||!eq(pop+8,[0x60a0,0xbc10,0xbc01,0x4700])||
        !eq(peek,[0xb500,0x1c02,0x7810,0x2800,0xd008,0x3801,0x7010,0x7811,0x0089,
            0x1c10,0x300c,0x1840,0x6800,0xe000,0x2000,0xbc02,0x4708]))return null;
        priorNative.push([ret,12],[pop,18],[peek,34]);
    }
    if(!eq(ad,[0xb510,0x1c04])||!eq(ad+6,[0x7f20,0x0080,0x1880,0x2332,0x5eca,0x6800,
            0x0092,0x1812,0x6812,0x1c20])||!eq(bl(ad+26),[0x4710]))return null;
    const bank=lit(ad+4,2);
    if((bank&3)||!fit(bank,4))return null;
    const forbidden=[[base,end-base],[runner-16,136],[start,span],...priorNative,[ad,32],
        [owner.events,20],[owner.coordinateRow,16],[owner.objectRow,24],
        [priorMap.movement.start,priorMap.movement.end-priorMap.movement.start],
        [previous.movement.start,previous.movement.end-previous.movement.start]];
    if(forbidden.some(([p,n],i)=>i!==2&&over(start,span,p,n)))return null;
    const ranges=[];
    for(const p of [start,start+7]){
        const from=w(p+3);
        if(!fit(from,2))return null;
        let count=0;
        while(count<32&&fit(from+count,1)&&b(from+count)!==0xfe)count++;
        if(!count||count===32||!fit(from,count+1)||b(from+count)!==0xfe||
            isProtected(from,count+1)!==false||[...forbidden,...ranges].some(([q,n])=>over(from,count+1,q,n)))return null;
        ranges.push([from,count+1]);
    }
    const handlers=new Map(),rows=[];
    function action(op){
        if(handlers.has(op))return handlers.get(op);
        const cell=bank+4*op;
        const conflict=(p,n)=>[...forbidden,...ranges,...rows].some(([q,m])=>over(p,n,q,m));
        if(!fit(cell,4)||isProtected(cell,4)!==false||conflict(cell,4))return null;
        const row=w(cell);
        const a2=fit(row,8)?w(row):0,k2=fit(row,8)?w(row+4):0;
        // No inferred entry from a following table. Check the neighboring
        // selector points exactly to the end, and retain just two leaves.
        if(postDoor&&(a2&1)&&(k2&1)&&eq(a2-1,[0x7842,0x2320,0x431a,0x7042,0x2001,0x8648,0x4770])){
            if(a2===k2||(row&3)||!fit(cell+4,4)||w(cell+4)!==row+8||!fit(row+8,4)||
                !eq(k2-1,[0x2001,0x4770])||isProtected(row,8)!==false||
                [[row,8],[a2-1,14],[k2-1,4]].some(([p,n])=>over(p,n,cell,8)||conflict(p,n))||
                over(row,8,a2-1,14)||over(row,8,k2-1,4)||over(a2-1,14,k2-1,4))return null;
            const out={action:op,kind:"flag-tail",cell,row,entries:[a2,k2]};
            handlers.set(op,out);rows.push([row,8],[cell,4]);return out;
        }
        if((row&3)||!fit(row,12)||isProtected(row,12)!==false||over(row,12,cell,4)||conflict(row,12))return null;
        const entries=[w(row),w(row+4),w(row+8)], [a,k,d]=entries.map(v=>v-1);
        if(entries.some(v=>!(v&1)||!fit(v-1,2))||new Set(entries).size!==3||
            !eq(d,[0x312c,0x7808,0x2240,0x4310,0x7008,0x2001,0x4770]))return null;
        let kind,init,tick,direction,directionLookup;
        if(eq(a,[0xb530,0x1c04,0x1c0d])&&fit(a+6,2)&&(h(a+6)&0xff00)===0x2200){
            kind="direction";direction=h(a+6)&255;init=bl(a+10);tick=bl(k+4);
            if(!eq(a+8,[0x2300])||!eq(a+14,[0x1c20,0x1c29])||bl(a+18)!==k||
                !eq(a+22,[0x0600,0x0e00,0xbc30,0xbc02,0x4708])||!eq(k,[0xb510,0x1c0c])||
                !eq(k+8,[0x0600,0x2800,0xd101,0x2000,0xe002,0x2002,0x8660,0x2001,0xbc10,0xbc02,0x4708])||
                !eq(init,[0xb5f0,0x4647,0xb480,0xb085,0x1c05,0x4688,0x1c1c,0x0612,0x0e12,0x0624,0x0e24,0x4669])||
                !eq(tick,[0xb530,0x1c04,0x1c0d,0x1c28])||!fit(bl(tick+8),2)||
                !eq(tick+12,[0x0600,0x2800,0xd101,0x2000,0xe00d,0x1c20])||!fit(bl(tick+24),2)||
                !eq(tick+28,[0x7820,0x2108,0x4308,0x7020,0x1c2a,0x322c,0x7810,0x2140,0x4308,0x7010,
                    0x2001,0xbc30,0xbc02,0x4708]))return null;
        }else{
            kind="counted-tail";init=bl(a+30);tick=k;directionLookup=bl(a+10);
            if(!eq(a,[0xb530,0xb081,0x1c04,0x1c0d])||!fit(a+8,2)||(h(a+8)&0xff00)!==0x2000||
                !fit(directionLookup,2))return null;
            direction=h(a+8)&255;
            if(!eq(a+14,[0x1c03,0x061b,0x0e1b,0x2004,0x9000,0x1c20,0x1c29,0x2200|direction])||
                !eq(a+34,[0x1c20,0x1c29])||bl(a+38)!==k||
                !eq(a+42,[0x0600,0x0e00,0xb001,0xbc30,0xbc02,0x4708])||
                !eq(init,[0xb570,0x4646,0xb440,0x4680,0x1c0e,0x1c11,0x1c1c,0x9d05,0x0609,0x0e09,0x0624,0x0e24,0x042d,0x0c2d])||
                !fit(bl(init+28),2)||!eq(init+32,[0x4640,0x1c31,0x1c22])||!fit(bl(init+38),2)||
                !eq(init+42,[0x1c32,0x322c,0x7811,0x2041,0x4240,0x4008,0x7010,0x2001,0x8670,
                    0x86b5,0xbc08,0x4698,0xbc70,0xbc01,0x4700])||
                !eq(k,[0xb500,0x8e88,0x3801,0x8688,0x0400,0x2800,0xd001,0x2000,0xe008,
                    0x2002,0x8648,0x1c0a,0x322c,0x7810,0x2140,0x4308,0x7010,0x2001,0xbc02,0x4708]))return null;
        }
        if(direction<1||direction>4||[[a,kind==="direction"?32:54],[k,kind==="direction"?30:40],[d,14],
            [init,kind==="direction"?24:72],[tick,kind==="direction"?56:40]].some(([p,n])=>
            conflict(p,n)||over(p,n,row,12)||over(p,n,cell,4)))return null;
        const old=[...handlers.values()];
        if(old.some(x=>x.kind!=="flag-tail"&&(x.entries[2]!==entries[2]||x.kind===kind&&(x.init!==init||x.tick!==tick||x.direction===direction))))return null;
        const out={action:op,kind,cell,row,entries,init,tick,direction,...(directionLookup?{directionLookup}:{})};
        handlers.set(op,out);rows.push([row,12],[cell,4]);return out;
    }
    const proved=[];
    for(let i=0;i<2;i++){
        const [from,n]=ranges[i],bytes=Array.from({length:n},(_,j)=>b(from+j)),
            actions=Array.from(new Set(bytes.slice(0,-1)),action);
        if(actions.some(x=>!x)||!actions.some(x=>x.kind==="direction"))return null;
        if(postDoor){
            if(n<3||n>4||handlers.get(bytes[n-2]).kind!=="flag-tail"||
                bytes.slice(0,-2).some(op=>handlers.get(op).kind!=="direction"))return null;
        }else for(let j=0;j<n-1;j++)if(handlers.get(bytes[j]).kind==="counted-tail"&&(i!==0||j!==n-2))return null;
        proved.push({kind:"offline-paired-movement-shape",apply:start+7*i,wait:i===1?wait:null,runner,base,end,owner,
            object:i===0?map:player,task,movement:{start:from,end:from+n,bytes,count:n-1,role:"bounded-paired-walk-then-terminal"},
            action:{dispatcher:ad,handlers:actions}});
    }
    const record=(offset,kind,params,operands)=>({offset,opcode:b(offset),target:target(offset),kind,params,operands});
    return {base,end,runner,...(postDoor?{offset:start,frontier}:{}),records:[
        record(start,"apply-paired-movement",[2,4],[map.id,ranges[0][0]]),
        record(start+7,"apply-paired-movement",[2,4],[player.id,ranges[1][0]]),
        record(wait,"wait-last-paired-movement",[2],[0]),...(postDoor?[]:[record(returnAt,"return",[],[])])],
        streams:proved,targets:[...new Set([target(start),target(wait),...(postDoor?[]:[returnTarget]),...[...handlers.values()].flatMap(h=>
            [...h.entries,...(h.init?[h.init|1]:[]),...(h.tick?[h.tick|1]:[]),...(h.directionLookup?[h.directionLookup|1]:[])])])]};
}
module.exports={prove,provePostDoor};
