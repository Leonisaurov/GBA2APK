"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// A committed compact owner and an independently proved preceding delay
// are prerequisites. Keep the original native close and countdown handlers.
function discover(rom,{compact,wait,after}={}){
    if(!compact||!wait)return null;
    const {base,end,runner,parent,child,source,cart,continuation:offset,records}=compact;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>=0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM),b=p=>rom.readUInt8(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const call=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    if(base!==wait.base||end!==wait.end||runner!==wait.runner||wait.frontier!==wait.offset+3||
        offset!==parent+8||compact.childCursor!==child+5||compact.buttonReturnCursor!==child+7||
        !fit(wait.offset,3)||!fit(parent,12)||!fit(child,8)||
        !fit(source,1)||!fit(cart,4)||w(cart)!==child||w(parent+2)!==source||
        (base&3)||(end&3)||end-base<128||end-base>1024||!fit(base,end-base))return null;
    const target=p=>{const a=base+4*b(p);return a<end?w(a):0;};
    const precedent=[[wait.offset,3],[parent,8]];
    if(after===undefined){
        if(parent!==wait.frontier)return null;
    }else{
        // A compact parent can immediately follow an independently proved
        // music pair. The earlier wait only certifies the delay ABI; do
        // not assume its cursor is also this scene's current predecessor.
        if(!after||after.base!==base||after.end!==end||after.runner!==runner||after.frontier!==parent||
            wait.frontier>parent-4||!fit(parent-4,4)||!Array.isArray(after.records)||after.records.length<2)return null;
        const [set,resume]=after.records.slice(-2),p=parent-4;
        if(set?.kind!=="set-map-music-override"||resume?.kind!=="resume-native-map-music"||
            [set,resume].some((r,i)=>{
                const q=p+3*i;
                return r.offset!==q||r.opcode!==b(q)||r.target!==target(q)||!(r.target&1);
            })||set.params?.length!==1||set.params[0]!==2||set.operands?.length!==1||set.operands[0]!==h(p+1)||
            resume.params?.length!==0||resume.operands?.length!==0)return null;
        precedent.push([p,4]);
    }
    if(records?.length!==6||records.some((r,i)=>{
        const p=i<2?parent+[0,6][i]:child+[0,5,6,7][i-2];
        return r.offset!==p||r.opcode!==b(p)||r.target!==target(p);
    })||records[5].kind!=="return"||records[3].kind!=="message-wait")return null;
    const earlier=wait.records?.[0],tick=wait.targets?.[1],close=target(offset),delay=target(offset+1);
    if(earlier?.kind!=="wait-frames"||earlier.offset!==wait.offset||earlier.opcode!==b(wait.offset)||
        earlier.target!==target(wait.offset)||earlier.target!==delay||earlier.opcode!==b(offset+1)||
        !(close&1)||close===delay||!(delay&1)||!(tick&1)||wait.targets?.[0]!==delay)return null;
    const native=proveClose(rom,{close,busyYield:records[3].nativeYield?.tag,messageHandler:compact.messageHandler}),
        timer=lit(delay+7,1),delayTick=lit(delay+11,1),timerTick=lit(tick+1,1);
    if(!native||!timer||!ram(timer.v,2)||(timer.v&1)||over(timer.v,2,native.busy,1)||
        delayTick?.v!==tick||timerTick?.v!==timer.v)return null;
    const forbidden=[[base,end-base],[runner-16,136],...precedent,[child,8],[source,1],[cart,4],
        ...native.spans,[delay-1,28],[tick-1,30],[wait.half,22],...[timer,delayTick,timerTick].map(x=>[x.at,4])];
    if(forbidden.some(([p,n])=>over(offset,4,p,n)))return null;
    return {base,end,runner,parent,offset,frontier:offset+4,records:[
        {offset,opcode:b(offset),target:close,kind:"close-message",params:[],operands:[]},
        {offset:offset+1,opcode:b(offset+1),target:delay,kind:"wait-frames",params:[2],operands:[h(offset+2)]}],
        targets:[close,delay,tick]};
}
function proveClose(rom,{close,busyYield,messageHandler}={}){
    if(!(close&1)||!(busyYield&1))return null;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>=0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>h(p+2*i)===v);
    const call=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const a=close-1,body=call(a+2),cleanup=call(body+2),restore=call(body+10),busy=lit(body+14,1),
        ownerBusy=lit(busyYield+1,0),task=lit(cleanup+2,0),
        finder=call(cleanup+4),destroy=call(cleanup+16),arena=lit(finder+6,1),arena2=lit(destroy+6,4),
        printer=call(messageHandler+14),printerBusy=lit(printer+4,4);
    if(!eq(a,[0xb500])||!eq(a+6,[0x2000,0xbc02,0x4708])||
        !eq(body,[0xb500])||!eq(body+6,[0x2000,0x2101])||
        !eq(body+16,[0x2000,0x7008,0xbc01,0x4700])||!busy||!ram(busy.v,1)||
        busy.v!==ownerBusy?.v||busy.v!==printerBusy?.v||
        !eq(restore,[0xb530,0x1c0c,0x0600,0x0e05,0x0624,0x0e24])||
        !eq(cleanup,[0xb500])||!(task?.v&1)||!fit(task.v-1,2)||
        !eq(cleanup+8,[0x0600,0x0e00,0x28ff,0xd001])||!eq(cleanup+20,[0xbc01,0x4700])||
        !arena||!ram(arena.v,640)||(arena.v&3)||arena2?.v!==arena.v||
        !eq(finder,[0xb500,0x1c03,0x2200])||
        !eq(finder+8,[0x7908,0x2801,0xd108,0x6808,0x4298,0xd105,0x0610,0x0e00,0xe007])||
        !eq(finder+32,[0x3128,0x3201,0x2a0f,0xddef,0x20ff,0xbc02,0x4708])||
        !eq(destroy,[0xb510,0x0600,0x0e00])||
        !eq(destroy+8,[0x0081,0x1809,0x00c9,0x190a,0x7910,0x2800,0xd029,0x2000,0x7110]))return null;
    return {busy:busy.v,spans:[[a,12],[body,24],[cleanup,24],[restore,12],[finder,46],[destroy,26],[task.v-1,2],
        [printer,40],...[busy,ownerBusy,task,arena,arena2,printerBusy].map(x=>[x.at,4])]};
}

module.exports={discover,proveClose};
