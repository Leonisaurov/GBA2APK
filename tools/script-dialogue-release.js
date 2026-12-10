"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

// Only the zero-adornment ending of TWO consecutive, independently
// matched compact messages. Script and renderer ownership still belongs
// to the caller. This proof provides no next-room or object script root.
function discover(rom,{third,fourth,state,engine}={}){
    if(!third||!fourth||!state||!engine?.catalog?.kinds?.get||!engine.catalog.opcodes?.get)return null;
    const {base,end,runner}=third,{half}=state;
    const fit=(p,n)=>Number.isInteger(p)&&Number.isInteger(n)&&n>0&&p>=ROM+0xc0&&p<=ROM+rom.length-n;
    const b=p=>rom.readUInt8(p-ROM),h=p=>rom.readUInt16LE(p-ROM),w=p=>rom.readUInt32LE(p-ROM);
    const eq=(p,v)=>!(p&1)&&fit(p,v.length*2)&&v.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,j)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|j<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    if(![fourth,state,engine].every(p=>p.base===base&&p.end===end&&p.runner===runner)||
        !fit(base,end-base)||(base&3)||(end&3)||end-base<128||end-base>1024||
        !fit(runner-16,136)||!fit(third.parent,23)||!fit(state.offset,state.frontier-state.offset)||
        state.frontier>third.parent||third.continuation!==third.parent+8||
        fourth.parent!==third.continuation||fourth.continuation!==fourth.parent+8||
        third.child!==fourth.child||third.cart!==fourth.cart||
        third.standardSite!==fourth.standardSite||third.messageHandler!==fourth.messageHandler||
        third.source===fourth.source||
        !eq(runner+84,[0x7811,0x1c50,0x60a0,0x0089,0x6de0,0x1841,0x6e20,0x4281,0xd2e6,0x6809,0x1c20])||
        !eq(bl(runner+106),[0x4708])||
        !eq(half,[0x1c03,0x689a,0x7810,0x3201,0x609a,0x7811,0x0209,0x4308,0x3201,0x609a,0x4770]))return null;
    const target=p=>base+4*b(p)<end?w(base+4*b(p)):0;
    const roles=["literal-word","standard","message","message-wait","button-wait","return"],
        params=[[1,4],[1],[4],[],[],[]],widths=[34,38,26,14,50,12],native=[[3,26],[4,164]],compactSpans=[];
    for(const c of [third,fourth]){
        const {parent,child,source,cart,childCursor,buttonReturnCursor,records}=c;
        if(!fit(child,8)||!fit(cart,4)||(cart&3)||w(cart)!==child||!fit(source,1)||
            b(parent+1)!==0||w(parent+2)!==source||w(child+1)!==0||
            childCursor!==child+5||buttonReturnCursor!==child+7||records?.length!==6||
            records.some((row,i)=>{
                const p=i<2?parent+[0,6][i]:child+[0,5,6,7][i-2],
                    info=(i===5?engine.catalog.opcodes:engine.catalog.kinds).get(b(p));
                return row.offset!==p||row.opcode!==b(p)||row.target!==target(p)||!(row.target&1)||
                    row.kind!==roles[i]||info?.kind!==row.kind||info.target!==row.target||
                    row.params?.length!==params[i].length||row.params.some((n,j)=>n!==params[i][j])||
                    !fit(row.target-1,widths[i]);
            })||records[0].operands?.length!==2||records[0].operands[0]!==0||records[0].operands[1]!==source||
            records[1].operands?.length!==1||records[1].operands[0]!==b(parent+7)||
            records[2].operands?.length!==1||records[2].operands[0]!==0||
            records.slice(3).some(x=>x.operands?.length!==0)||
            records[2].target-1!==c.messageHandler||records[1].target-1+24!==c.standardSite||
            native.some(([i,width])=>{
                const y=records[i].nativeYield,entry=engine.catalog.kinds.get(records[i].opcode)?.nativeYield;
                return !y||!entry||y.width!==width||entry.width!==width||y.tag!==entry.tag||!(y.tag&1)||!fit(y.tag-1,width);
            }))return null;
        const std=engine.catalog.stds?.get(records[1].opcode),selected=std?.first+4*b(parent+7);
        if(!std||selected!==cart||cart>=std.end||!fit(std.first,std.end-std.first)||std.at+ROM!==c.standardSite)return null;
        compactSpans.push([child,8],[cart,4],[source,1],...records.map((r,i)=>[r.target-1,widths[i]]),
            ...native.map(([i,n])=>[records[i].nativeYield.tag-1,n]));
    }
    const offset=fourth.continuation,id=h(offset+1),value=h(offset+3),v=target(offset)-1,
        rel=target(offset+5)-1,stop=target(offset+6)-1;
    const catalog=engine.catalog,vt=catalog.opcodes.get(b(offset)),rt=catalog.kinds.get(b(offset+5)),
        st=catalog.opcodes.get(b(offset+6));
    if([v,rel,stop].some(x=>x&1)||new Set([v,rel,stop]).size!==3||
        vt?.kind!=="var"||vt.target!==v+1||vt.arity!==2||
        rt?.kind!=="release"||rt.target!==rel+1||rt.params?.length!==0||
        st?.kind!=="end"||st.target!==stop+1||st.arity!==0||id<0x4000||id>=0x8000)return null;
    const writers=(state.records??[]).filter(r=>r.kind==="var"&&r.operands?.[0]===id);
    if(writers.length!==1)return null;
    const old=writers[0];
    if(!fit(old.offset,5)||old.offset<state.offset||old.offset+5>state.frontier||old.target!==v+1||
        old.opcode!==b(old.offset)||target(old.offset)!==old.target||
        old.params?.length!==2||old.params.some(x=>x!==2)||old.operands.length!==2||
        h(old.offset+1)!==id||h(old.offset+3)!==old.operands[1]||value!==old.operands[1]+1)return null;
    const varPtr=bl(v+12),endNative=bl(stop+2),unlock=bl(rel+2),reset=bl(rel+40),actor=lit(rel+28,1),
        resetArena=lit(reset+4,5),busy=lit(unlock+14,1);
    if(!eq(v,[0xb530,0x1c05])||bl(v+4)!==half||!eq(v+8,[0x0400,0x0c00])||
        !fit(varPtr,2)||!eq(v+16,[0x1c04,0x1c28])||bl(v+20)!==half||
        !eq(v+24,[0x8020,0x2000,0xbc30,0xbc02,0x4708])||
        !eq(stop,[0xb500])||!eq(stop+6,[0x2000,0xbc02,0x4708])||
        !eq(endNative,[0x2100,0x7041,0x6081,0x4770])||
        !eq(rel,[0xb500])||!eq(rel+6,[0x20ff,0x2100,0x2200])||!fit(bl(rel+12),2)||
        !eq(rel+16,[0x1c01,0x0609,0x0e09,0x00c8,0x1840,0x0080])||
        !actor||!ram(actor.value,576)||(actor.value&3)||resetArena?.value!==actor.value||
        !eq(rel+30,[0x1840])||!fit(bl(rel+32),2)||!fit(bl(rel+36),2)||
        !eq(rel+44,[0x2000,0xbc02,0x4708])||!eq(reset,[0xb530,0x2400])||
        !eq(reset+6,[0x00e0,0x1900,0x0080,0x1941,0x7808,0x07c0,0x2800,0xd002,0x1c08])||
        !fit(bl(reset+24),2)||!eq(reset+28,[0x1c60,0x0600,0x0e04,0x2c0f,0xd9ef,0xbc30,0xbc01,0x4700])||
        !eq(unlock,[0xb500])||!fit(bl(unlock+2),2)||!eq(unlock+6,[0x2000,0x2101])||
        !fit(bl(unlock+10),2)||!busy||!ram(busy.value,1)||!eq(unlock+16,[0x2000,0x7008,0xbc01,0x4700]))return null;
    if([[base,end-base],[runner-16,136],[half,22],[v,34],[varPtr,2],[rel,50],[stop,12],[endNative,8],
        [unlock,24],[reset,44],[state.offset,state.frontier-state.offset],[third.parent,16],
        [actor.at,4],[resetArena.at,4],[busy.at,4],...compactSpans].some(([a,n])=>over(offset,7,a,n)))return null;
    return {base,end,runner,offset,frontier:offset+7,half,records:[
        {offset,opcode:b(offset),target:v+1,kind:"var",params:[2,2],operands:[id,value]},
        {offset:offset+5,opcode:b(offset+5),target:rel+1,kind:"release-map-actors",params:[],operands:[]},
        {offset:offset+6,opcode:b(offset+6),target:stop+1,kind:"end",params:[],operands:[]}],
        targets:[v+1,rel+1,stop+1]};
}
module.exports={discover};
