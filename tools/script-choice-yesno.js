"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// One independently owned confirmation prompt, no result branch or menu
// scheduling from this compiler helper. The original guest alone opens
// its menu after printing, sleeps, and selects/cancels in its own task.
function discover(rom,{engine,root}={}){
    if(!engine?.catalog?.kinds?.get||!engine.catalog.opcodes?.get)return null;
    const {base,end,runner,catalog}=engine;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,a)=>!(p&1)&&fit(p,a.length*2)&&a.every((v,i)=>h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    if(!fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||!fit(root,8)||b(root+1)!==0||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708]))return null;
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const match=(p,kind,params,operands)=>{
        if(!fit(p,1))return null;
        const opcode=b(p),info=(kind==="return"?catalog.opcodes:catalog.kinds).get(opcode),t=target(p);
        if(info?.kind!==kind||t!==info.target||!(t&1)||!fit(t-1,2)||
            (info.params??[]).length!==params.length||params.some((n,i)=>n!==info.params[i]))return null;
        return {...info,offset:p,opcode,params,operands};
    };
    const source=w(root+2),selector=b(root+7),load=match(root,"literal-word",[1,4],[0,source]),
        std=match(root+6,"standard",[1],[selector]);
    if(!load||!std||!fit(source,1))return null;
    const standard=catalog.stds?.get(std.opcode),cart=standard?.first+4*selector;
    if(!standard||!fit(standard.first,standard.end-standard.first)||standard.first&3||standard.end&3||
        standard.end-standard.first<8||standard.end-standard.first>128||!fit(cart,4)||cart>=standard.end||
        standard.at+ROM!==std.target-1+24)return null;
    const child=w(cart);
    if(!fit(child,10)||w(child+1)!==0)return null;
    const message=match(child,"message",[4],[0]),ready=match(child+5,"message-wait",[],[]);
    if(!message||!ready||ready.nativeYield?.width!==26||!(ready.nativeYield.tag&1)||!fit(ready.nativeYield.tag-1,26))return null;
    const opcode=b(child+6),x=b(child+7),y=b(child+8);
    // child+8 is second operand, RETURN follows it (child+9).
    // Validate all ten bytes before granting any child script receipt.
    if(!fit(child,10)||x>=30||y>=20)return null;
    return proveMenu({rom,fit,b,w,eq,bl,lit,target,match,root,source,base,end,runner,load,std,standard,child,cart,message,ready,opcode,x,y});
}

function proveMenu({fit,b,eq,bl,lit,target,match,root,source,base,end,runner,load,std,standard,child,cart,message,ready,opcode,x,y}){
    const ret=match(child+9,"return",[],[]),tag=target(child+6),a=tag-1,open=bl(a+18),stop=bl(a+34);
    if(!ret||!(tag&1)||!eq(a,[0xb500,0x6882,0x7813,0x3201,0x6082,0x7811,0x3201,0x6082,0x1c18])||
        !eq(a+22,[0x0600,0x0e00,0x2801,0xd001,0x2000,0xe002])||
        !eq(a+38,[0x2001,0xbc02,0x4708])||!eq(stop+2,[0x2001,0x7008,0x4770]))return null;
    const task=lit(open+2,4),result=lit(open+28,1),mode=lit(stop,1),engineGate=lit(open+34,0),
        find=bl(open+6),create=bl(open+54);
    if(!task||!(task.value&1)||!result||(result.value&1)||!ram(result.value,2)||
        !mode||!ram(mode.value,1)||over(mode.value,1,result.value,2)||!engineGate||!(engineGate.value&1)||
        !eq(open,[0xb510])||!eq(open+4,[0x1c20])||!fit(find,2)||
        !eq(open+10,[0x0600,0x0e00,0x2801,0xd104,0x2000,0xe012,0])||
        !eq(open+30,[0x20ff,0x8008])||!fit(bl(open+36),2)||!eq(open+40,[0x0600,0x2800,0xd105])||
        !fit(bl(open+46),2)||!eq(open+50,[0x1c20,0x2150])||!fit(create,2)||
        !eq(open+58,[0x2001,0xbc10,0xbc02,0x4708]))return null;
    const t=task.value-1,arena=lit(t+6,1),no=lit(t+78,1),yes=lit(t+88,1),input=bl(t+36),resume=bl(t+100),
        resumeSlot=lit(resume+2,1),lock=bl(resume+8),lockSlot=lit(lock,1);
    if(!arena||(arena.value&3)||!ram(arena.value,640)||no?.value!==result.value||yes?.value!==result.value||
        resumeSlot?.value!==mode.value||!lockSlot||!ram(lockSlot.value,1)||lockSlot.value===mode.value||
        !eq(t,[0xb510,0x0600,0x0e04])||
        !eq(t+8,[0x00a0,0x1900,0x00c0,0x1841,0x898a,0x230c,0x5ec8,0x2804,0xdc04,0x1c50,0x8188,0xe023])||
        !fit(input,2)||!eq(t+40,[0x0600,0x1601,0x2001,0x4240,0x4281,0xd009,0x4281,0xdc03,0x3801,0x4281,
            0xd014,0xe00e,0x2900,0xd009,0x2901,0xd10a,0x2005])||
        !fit(bl(t+74),2)||!eq(t+80,[0x2000,0xe003])||
        !eq(t+90,[0x2001,0x8008,0x1c20])||!fit(bl(t+96),2)||
        !eq(t+104,[0xbc10,0xbc01,0x4700])||
        !eq(resume,[0xb500])||!eq(resume+4,[0x2000,0x7008])||
        !eq(resume+12,[0xbc01,0x4700])||!eq(lock+2,[0x2001,0x7008,0x4770]))return null;
    const natives=[[base,end-base],[runner-16,136],[standard.first,standard.end-standard.first],
        [load.target-1,34],[std.target-1,38],[message.target-1,26],[ready.target-1,14],[ready.nativeYield.tag-1,26],
        [ret.target-1,12],[a,44],[open,76],[stop,8],[t,116],[input,2],[resume,16],[lock,8],
        ...[task,result,mode,engineGate,arena,no,yes,resumeSlot,lockSlot].map(x=>[x.at,4])];
    if([[root,8],[child,10],[source,1]].some(([p,n],i,spans)=>
        natives.some(([q,m])=>over(p,n,q,m))||spans.slice(i+1).some(([q,m])=>over(p,n,q,m))))return null;
    const menu={offset:child+6,opcode,target:tag,kind:"yes-no-menu",params:[1,1],operands:[x,y]};
    return {base,end,runner,offset:root,frontier:root+8,child,cart,standardSite:std.target-1+24,
        records:[load,std,message,ready,menu,ret],nativeYields:[ready.nativeYield],
        readers:[{at:a+4,reg:3,src:2,plus:0},{at:a+10,reg:1,src:2,plus:0}],
        targets:[...new Set([load.target,std.target,message.target,ready.target,ready.nativeYield.tag,ret.target,tag,task.value])],
        result:{address:result.value,width:2,schedulerState:mode.value,task:task.value},
        messageSource:{kind:"compact",base,end,runner,parent:root,child,source,handler:message.target-1,cart,
            childCursor:child+5,continuation:root+8}};
}
module.exports={discover};
