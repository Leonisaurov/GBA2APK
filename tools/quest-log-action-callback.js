"use strict";
const R=0x08000000,H=v=>"0x"+v.toString(16),find=require("./halfword-candidates");
const Name=require("./quest-log-scratch-name"),Scene=require("./quest-log-scene-table"),Width=require("./quest-log-event-width");
function prepare(rom,{width}={},fence=()=>false){
    const d=width?.dispatch;
    if(width?.kind!=="quest-log-event-width"||d?.kind!=="quest-log-scene-event-table"||
        width.lower!==3||width.upper!==42||d.eventMask!==0xfff)return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((x,i)=>x===null||h(p+2*i)===x),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const at=((p+4)&~3)+4*(h(p)&255);
            return fit(at,4)?{at,v:w(at)}:null;
        }, ram=(p,n)=>Number.isInteger(p)&&p>=0x02000000&&p<=0x02040000-n;
    const plans=[];
    for(const off of find(rom,0xffff,0x281f,0xc0+96,rom.length-70)){
        const p=R+off,owner=p-0x60,step=bl(p+0x30),tick=bl(p+12);
        const cached=lit(p+4,5),clock=lit(p-4,4);
        if(cached?.v!==width.counter||!clock||!ram(clock.v,4)||(clock.v&3)||
            !eq(owner,[0xb530,null,0x7821,0x200f,0x4008])||lit(owner+2,4)?.v!==clock.v||
            !eq(p-4,[null,0x7860,0x281f,0xd81d,null,0x0080,0x1940,0x6800,null,null,0x0600,0x0e00,0x2801,0xd107])||
            !eq(p+40,[0x7860,0x0080,0x1940,0x6800,null,null,0x0600,0x0e00,0x2801,0xd101])||
            !fit(step,92)||!fit(tick,68))continue;
        const initTable=lit(step+28,2),tickTable=lit(tick+20,1),mask=lit(step+32,0),
            event=lit(step+48,2),flag=lit(tick+4,4),time=lit(step+8,1),veneer=bl(step+44);
        if(!initTable||tickTable?.v!==initTable.v||mask?.v!==d.eventMask||
            !event||flag?.v!==event.v||!ram(event.v,4)||(event.v&3)||
            !time||!ram(time.v,2)||!eq(veneer,[0x4708])||bl(tick+32)!==veneer||
            !eq(step,[0xb510,0x1c04,0x2800,0xd004,null,0x8840,0x8809,0x4288,0xd904,0x2000,0xe019])||
            !eq(step+28,[null,0x8821,null,0x4008,0x0080,0x1880,0x6801,0x1c20,null,null,null,
                0x8821,0x7011,0x20f0,0x0200,0x4008,0x0b00,0x7050,0x2800,0xd001,0x2001,0x8050,
                0x2001,0xbc10,0xbc02,0x4708])||
            !eq(tick,[0xb510,0x1c02,null,0x8860,0x2800,0xd103,0x2000,0xe014])||
            !eq(tick+20,[null,0x7820,0x0080,0x1840,0x6801,0x1c10,null,null,0x8860,0x3001,0x8060,
                0x0400,0x0c00,0x7864,0x42a0,0xd901,null,null,0x2001,0xbc10,0xbc02,0x4708]))continue;
        const wrappers=[];
        for(let q=owner-0x1800;q<owner-40;q+=2){
            if(!eq(q,[0xb510,null,0x780a,0x240f,0x1c20,0x4010,0x1c0b,0x2802,0xd103])||
                lit(q+2,1)?.v!==clock.v||lit(q+58,0)?.v!==width.counter||bl(q+72)!==owner||
                !eq(q+50,[0xd009,0x7858,0x281f,null,null,0x7859,0x0089,0x1809,0x6808,0x2800,0xd009]))continue;
            for(let a=q-0x90;a<q-4;a+=2){
                const slot=lit(a,1),value=lit(a+2,0);
                if(!slot||!ram(slot.v,4)||(slot.v&3)||value?.v!==(q|1)||
                    !eq(a+4,[0x6008,0xbc01,0x4700])||
                    !eq(a-32,[0xb500,0x0600,0x0e00,null,0x7008,0x2801,0xd108]))continue;
                const inv=[];
                for(let t=q-0x150;t<q-8;t+=2)
                    if(eq(t,[0xb500,null,0x6800,0x2800,0xd001,null,null,0xbc01,0x4700])&&
                        lit(t+2,0)?.v===slot.v&&eq(bl(t+10),[0x4700]))inv.push(t);
                if(inv.length===1)wrappers.push({callback:q|1,cell:slot.v,invoke:(inv[0]+14)|1,outer:(q+76)|1});
            }
        }
        if(wrappers.length!==1)continue;
        const table=initTable.v;
        if((table&3)||!fit(table,(width.upper+1)*4)||table+(width.upper+1)*4!==width.base)continue;
        for(let id=width.lower;id<=width.upper;id++){
            const at=table+id*4;
            if(width.sizes[id-width.lower]!==6||fence(at,4)!==false)continue;
            const tag=w(at),fn=tag-1;
            if(!(tag&1)||!eq(fn,[0xb5f0,0x1c01,0x2000|id,null,null,0x1c05,0x786e,null,0x7829,null,null,
                null,null,0x00b1,0x1889,0x6809])||
                !eq(fn+0xd0,[0xbcf0,0xbc02,0x4708])||!fit(bl(fn+18),2)||!fit(bl(fn+32),2)||
                [[step,92],[tick,68],[owner,166],[table,(width.upper+1)*4]].some(([a,n])=>fn<a+n&&a<fn+8))continue;
            const getter=bl(fn+6);
            if(lit(getter+4,2)?.v!==event.v||lit(getter+8,2)?.v!==width.base||
                !eq(getter,[0x0400,0x0c00,null,0x8853,null,0x1880,0x7800,0x3804,0x4358,0x3004,0x1809,0x1c08,0x4770]))continue;
            plans.push({kind:"quest-log-action-callback",id,tag,at,table,step,tick,owner,counter:width.counter,event:event.v,
                clock:clock.v,scene:d.scene,save:d.save,stride:d.stride,offset:d.offset,
                sites:[step+40,tick+28],links:[(p+52)|1,(p+16)|1],...wrappers[0]});
            if(plans.length>1)return null;
        }
    }
    return plans[0]??null;
}
function nominate(rom){
    const no=()=>false,out=[];
    for(const p of find(rom,0xffff,0xb500,0xc0,rom.length-8)){
        if((rom.readUInt16LE(p+2)&0xff00)!==0x4800||(rom.readUInt16LE(p+4)&0xf800)!==0xf000)continue;
        const entry=R+p,name=Name.prepare(rom,entry,no);
        if(!name)continue;
        const dispatch=Scene.prepare(rom,{entry,name},no),width=Width.prepare(rom,{entry,name,dispatch},no,no);
        const one=prepare(rom,{width},no);
        if(one)out.push(one.tag);
        if(out.length>1)return [];
    }
    return out;
}
// A second native getter consumes the same one proved width lane, but
// only through the admitted action's original getter call and record.
function prepareGetter(rom,{width,action}={},fence=()=>false){
    if(width?.kind!=="quest-log-event-width"||action?.kind!=="quest-log-action-callback"||
        width.counter!==action.counter||width.dispatch?.scene!==action.scene||width.dispatch?.save!==action.save||
        width.sizes[action.id-width.lower]!==6)return null;
    const h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),fit=(p,n)=>p>=R+0xc0&&p<=R+rom.length-n;
    const call=action.tag-1+6;
    if(!fit(call,4)||(h(call)&0xf800)!==0xf000||(h(call+2)&0xf800)!==0xf800)return null;
    const getter=call+4+((h(call)<<21)>>9)+2*(h(call+2)&2047),at=width.base+action.id;
    const shape=[0x0400,0x0c00,null,0x8853,null,0x1880,0x7800,0x3804,0x4358,0x3004,0x1809,0x1c08,0x4770];
    if(!fit(getter,26)||!shape.every((v,i)=>v===null||h(getter+2*i)===v)||
        !fit(at,1)||rom.readUInt8(at-R)!==6||fence(at,1)!==false)return null;
    const readLiteral=p=>{
        if((h(p)&0xff00)!==0x4a00)return null;
        const slot=((p+4)&~3)+4*(h(p)&255);
        return fit(slot,4)?w(slot):null;
    };
    if(readLiteral(getter+4)!==action.event||readLiteral(getter+8)!==width.base)return null;
    return {getter,site:getter+12,call:(call+4)|1,base:width.base,at,
        startReturn:(action.step+48)|1,tickReturn:(action.tick+36)|1};
}
// Link one native event variant to an already-owned stock glyph span.
// No source byte or adjacent pointer row is published here.
function prepareText(rom,{action,getter,menuText}={},fence=()=>false){
    if(action?.kind!=="quest-log-action-callback"||!getter||getter.call!==((action.tag+9)|1)||
        !(menuText?.exports instanceof Map)||!(menuText?.sites instanceof Map))return null;
    const fn=action.tag-1,fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        eq=(p,xs)=>!(p&1)&&fit(p,2*xs.length)&&xs.every((v,i)=>v===null||h(p+2*i)===v),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const a=((p+4)&~3)+4*(h(p)&255);
            return fit(a,4)?{a,v:w(a)}:null;
        };
    if(bl(fn+6)!==getter.getter||
        !eq(fn+10,[0x1c05,0x786e,null,0x7829,null,null,null,null,0x00b1,0x1889,0x6809]))return null;
    const format=bl(fn+18),dest=lit(fn+22,0),row=lit(fn+24,2),copy=bl(fn+32);
    if(!dest||(dest.v&3)||dest.v<0x02000000||dest.v>0x02040000-24||
        !eq(format,[0xb500,0x0409,0x0c09,0x2200,null,null,0xbc02,0x4708])||!fit(bl(format+8),2)||
        !eq(copy,[0xb500,0x1c03,0xe002,0x701a,0x3301,0x3101,0x780a,0x1c10,
            0x28ff,0xd1f8,0x20ff,0x7018,0x1c18,0xbc02,0x4708])||
        menuText.sites.get(copy+12)!=="R[2]=NativeMenuText.read(g,R[1]);"||
        !row||(row.v&3)||!fit(row.v,4)||fence(row.v,4)!==false)return null;
    const ptr=w(row.v),over=(a,n,b,m)=>a<b+m&&b<a+n;
    const owners=[[fn,36],[format,16],[copy,30],[dest.a,4],[row.a,4],[action.at,4],[getter.getter,26]];
    if(!fit(ptr,2)||owners.some(([p,n])=>over(row.v,4,p,n)))return null;
    const tokens=require("./menu-text-lowering").decode(rom,ptr,ptr+24);
    if(!tokens||tokens.length<2||tokens[tokens.length-1].kind!=="end"||
        !tokens.slice(0,-1).some(x=>x.code!==0)||
        tokens.some((t,i)=>t.address!==ptr+i||!(t.kind==="glyph"&&t.code<=246||i===tokens.length-1&&t.code===255)||
            t.operands.length!==0||menuText.exports.get(t.address)?.kind!==t.kind||menuText.exports.get(t.address)?.expr!==t.code)||
        [...owners,[row.v,4]].some(([p,n])=>over(ptr,tokens.length,p,n)))return null;
    return {site:fn+30,base:row.v,ptr,dest:dest.v,copy,copySite:copy+12};
}
// The original recorder copies two payload bytes unchanged: this proof
// trusts no cardinality beyond variant zero. Only the stock class 3 path
// and its one FD01 template, not neighboring classes, enter the receipt.
function prepareRender(rom,{action,getter,text}={},fence=()=>false,byteFence=fence){
    if(action?.kind!=="quest-log-action-callback"||!getter||!text)return null;
    const fn=action.tag-1,fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),b=p=>rom.readUInt8(p-R),
        eq=(p,xs)=>!(p&1)&&fit(p,2*xs.length)&&xs.every((v,i)=>v===null||h(p+2*i)===v),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const a=((p+4)&~3)+4*(h(p)&255);
            return fit(a,4)?{a,v:w(a)}:null;
        }, goodRAM=(a,n)=>Number.isInteger(a)&&a>=0x02000000&&a<=0x02040000-n,
        overlap=(a,n,b,m)=>a<b+m&&b<a+n;
    const row=lit(fn+36,0),output=lit(fn+188,0),desc=lit(fn+190,2),expand=bl(fn+200);
    if(!row||!desc||!output||!goodRAM(output.v,64)||!fit(row.v,1)||b(row.v)!==3||
        (desc.v&3)||!fit(desc.v+12,4)||text.site!==fn+30||bl(fn+32)!==text.copy||
        !eq(fn+36,[null,0x1831,0x7808,0x2805,0xd146])||
        !eq(fn+188,[null,null,0x7809,0x0089,0x1889,0x6809,null,null,0x1caf,0x1c38,0xbcf0,0xbc02,0x4708])||
        byteFence(row.v,1)!==false||fence(desc.v+12,4)!==false)return null;

    const writeTable=action.table-4*43,slot=writeTable+4*action.id;
    if(!fit(slot,4))return null;
    const writer=w(slot)-1;
    if(!eq(writer,[0xb510,0x1c02,0x1c0c,0x2000|action.id,0x1c11,null,null,0x1c02,0x2a00,0xd101,
        0x2000,0xe00b,0x7820,0x7010,0x7860,0x7050,0x0600,0x0e00,0x2824,0xd102])||
        !eq(writer+46,[0x1c90,0xbc10,0xbc02,0x4708]))return null;
    const allocator=bl(writer+10);
    if(!eq(allocator,[0xb5f0,0x1c0c,0x0400,0x0c07,null,0x7840,0x2800,0xd107,null,0x1838,0x7806])||
        lit(allocator+8,0)?.v!==action.event||lit(allocator+16,0)?.v!==getter.base)return null;
    const dispatches=[];
    for(let a=allocator-0x800;a<allocator-26;a+=2){
        if(lit(a,0)?.v===writeTable&&eq(a+2,[0x882a,0x0092,0x1812,null,0x6820,0x1d29,0x6812])&&eq(bl(a+16),[0x4710]))
            dispatches.push(a);
    }
    if(!dispatches.length||dispatches.length>4)return null;

    const p=expand+56,dispatch=lit(expand+20,1);
    if(!eq(expand,[0xb530,0x1c04,0x1c0d,0x782a,0x3501,0x1c10,0x38fa,0x2805,0xd863,0x0080,null,0x1840,0x6800,0x4687])||
        dispatch?.v!==expand+32||!fit(dispatch.v,24)||w(dispatch.v+12)!==p||
        !eq(p,[0x7828,0x3501,null,null,0x1c01,0x1c20,null,null,0x1c04,0xe7dc])||bl(p+12)!==expand)return null;
    const provider=bl(p+4),pool=lit(provider+6,1);
    if(!eq(provider,[0xb500,0x280d,0xd808,null,0x0080,0x1840,0x6800,null,null,0xe002])||
        !pool||!fit(pool.v,4*14)||!eq(bl(provider+14),[0x4700]))return null;
    const playerTag=w(pool.v+4),player=playerTag-1,save2=lit(player,0);
    if(!(playerTag&1)||!save2||save2.v<0x03000000||save2.v>0x03007ffc||(save2.v&3)||
        !eq(player+2,[0x6800,0x4770]))return null;

    const template=w(desc.v+12);
    if(!fit(template,3))return null;
    const tokens=require("./menu-text-lowering").decode(rom,template,template+64);
    if(!tokens||tokens.length<3||tokens[0].kind!=="placeholder"||tokens[0].operands.join()!=="1"||
        tokens.slice(1,-1).some(x=>x.kind!=="glyph"||x.code>246||x.operands.length!==0)||
        tokens[tokens.length-1].kind!=="end"||!tokens.slice(1,-1).some(x=>x.code!==0))return null;
    const glyphs=tokens.slice(1,-1).map(x=>x.code),len=glyphs.length+3;
    if(glyphs.length+8>64||Array.from({length:len},(_,i)=>i).some(i=>byteFence(template+i,1)!==false))return null;
    const code=[[fn,216],[expand,76],[provider,38],[player,6],[writer,54],[allocator,42],[pool.v,56],
        [row.a,4],[desc.a,4],[output.a,4],[action.at,4],[text.base,4],
        ...dispatches.map(x=>[x,20])];
    const cells=[[row.v,1],[desc.v+12,4],[template,len]];
    if(cells.some(([a,n],i)=>code.concat(cells.slice(i+1)).some(([b,m])=>overlap(a,n,b,m))))return null;
    return {classAt:row.v,descBase:desc.v,descAt:desc.v+12,template,glyphs,output:output.v,save2:save2.v,
        expand,provider,providerRead:provider+12,playerTag,playerSlot:pool.v+4,
        copyReturn:(fn+36)|1,expandReturn:(fn+204)|1,sites:[fn+40,fn+192,fn+198,expand+6,p]};
}
// Three stock adjacent 4bpp tiles assemble one native 30x6 scratch
// rectangle. The subsequent window transfer reads RAM and is untouched.
function prepareBackdrop(rom,{action,render}={},fence=()=>false){
    if(action?.kind!=="quest-log-action-callback"||!render)return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const a=((p+4)&~3)+4*(h(p)&255);
            return fit(a,4)?{a,v:w(a)}:null;
        },ram=(p,n)=>Number.isInteger(p)&&p>=0x02000000&&p<=0x02040000-n,
        over=(a,n,b,m)=>a<b+m&&b<a+n;
    const o=action.owner,advance=bl(o+156),print=bl(advance+60),build=bl(print+58),
        src=lit(build+16,0),count=lit(build+80,2),bios=bl(build+82),
        holder=lit(print+12,5),output=lit(print+8,2),styleIndex=lit(print+64,1),style=lit(print+78,1);
    if(bl(o+120)!==advance||lit(advance+2,4)?.v!==action.clock||lit(advance+40,0)?.v!==action.event||
        !eq(advance,[0xb510,null,0x7821,0x220f,0x400a,0x2a00,0xd118])||
        !eq(advance+42,[0x8840,0x2800,0xd102,0x7860,0x3001,0x7060,0x7860,0x2820,0xd804])||
        !eq(print,[0xb530,0xb085,0x2400,0x2100,null,0x7810,null,0x28ff,0xd00f])||
        !eq(print+50,[0x78a8,null,null,0x78a8,null,null,0x78a8,null,0x1861,0x780b])||
        !eq(print+70,[0x2101,0x9100,0x2200,0x9201,null,0x9102,0x9203,null,0x9104,0x2102,0x2202])||
        output?.v!==render.output||lit(print+84,1)?.v!==render.output||
        !holder||!ram(holder.v,3)||!src||!styleIndex||styleIndex.v!==src.v+96||!style||style.v!==src.v-4||
        !eq(build,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0x0600,0x0e00,0x4682,null,0x4681,0x20b4,0x0140])||
        !eq(build+28,[0x4680,0x2800,0xd02c,0x2100,0x2900,0xd005,0x2905,0xd005,0x2001,0xe004])||
        src.a!==build+48||!eq(build+52,[0x2000,0xe000,0x2002,0x2400,0x0146,0x0108,0x1c4f,0x1a40,0x0045,0x1929,
            0x0149,0x4441,0x464a,0x1990,null,null,null,0x1c60,0x0600,0x0e04,0x2c1d,0xd9f2,0x0638,0x0e01,0x2905,0xd9dd,
            0x22b4,0x0152,0x4650,0x4641,0x2300])||
        !eq(build+118,[0x4640,null,null,0xbc38,0x4698,0x46a1,0x46aa,0xbcf0,0xbc01,0x4700])||
        count?.v!==0x04000008||!eq(bios,[0xdf0b,0x4770]))return null;
    const alloc=bl(build+24),free=bl(build+120),upload=bl(build+114),heap=lit(alloc+4,0);
    if(!heap||heap.v<0x03000000||heap.v>0x03007ffc||(heap.v&3)||
        lit(free+4,0)?.v!==heap.v||
        !eq(alloc,[0xb500,0x1c01,null,0x6800,null,null,0xbc02,0x4708])||
        !eq(free,[0xb500,0x1c01,null,0x6800,null,null,0xbc01,0x4700])||
        !eq(upload,[0xb570,0x1c0e,0x0600,0x0e04,0x0415,0x041b,0x0c1a,0x2d00,0xd010])||
        !eq(upload+66,[0x6801,0x1889,0x1c30])||bl(upload+40)!==bios||!eq(bl(upload+72),[0xdf11,0x4770]))return null;
    const arena=lit(upload+52,1),allocator=bl(alloc+8);
    if(!arena||!ram(arena.v,384)||(arena.v&3)||lit(upload+18,1)?.v!==arena.v||
        !eq(allocator,[0xb5f0,0x1c0d,null,0x6010,null,0x6008,0x2003,0x4028,0x2800,0xd002,0x08a8,0x3001,0x0085])||
        !eq(allocator+32,[0x8820,0x2800,0xd12c,0x6863,0x42ab,0xd329,0x1b58,0x281f,0xd80a,
            0x2001,0x8020,0x1c20,0x3010,0xe02f])||
        !eq(allocator+84,[0x2101,0x8021,0x6065]))return null;
    if((src.v&3)||!fit(src.v,96)||fence(src.v,96)!==false||
        [[src.a,4],[count.a,4],[holder.a,4],[output.a,4],[styleIndex.a,4],[style.a,4],
            [build,144],[print,116],[advance,74],[upload,84],[bios,4],[allocator,122],[render.template,render.glyphs.length+3]]
            .some(([p,n])=>over(src.v,96,p,n)))return null;
    return {site:bios,src:src.v,tiles:[0,1,2].map(i=>Array.from({length:8},(_,j)=>w(src.v+32*i+4*j))),
        heap:heap.v,holder:holder.v,arena:arena.v,link:(build+86)|1,
        buildReturn:(print+62)|1,printReturn:(advance+64)|1,advanceReturns:[(o+124)|1,(o+160)|1]};
}
function backdropSource(q,p){
    return [
        "private static final int[][] BACKDROP={"+p.tiles.map(t=>"{"+t.map(H).join(",")+"}").join(",")+"};",
        "static boolean backdrop(Game g){int[] r=g.R;int sp=r[13],base=r[8],win=r[10],x=r[4],y=r[5]/30;",
        "if((sp&3)!=0||r[14]!="+H(p.link)+"||r[2]!=0x04000008||r[9]!="+H(p.src)+"||win<0||win>31||",
        "base<0x02000010||base>0x02040000-5760||(base&3)!=0||x<0||x>29||r[5]!=30*y||y<0||y>5||",
        "r[6]!=32*(y==0?0:y==5?2:1)||r[7]!=y+1||r[0]!=r[9]+r[6]||r[1]!=base+32*(r[5]+x))return false;",
        "int advance=word(g,68);if(word(g,28)!="+H(p.buildReturn)+"||word(g,60)!="+H(p.printReturn)+"||",
        "(advance!="+H(p.advanceReturns[0])+"&&advance!="+H(p.advanceReturns[1])+")||word(g,80)!="+H(q.outer)+"||word(g,88)!="+H(q.invoke)+"||",
        "word(g,"+H(q.cell)+"-sp)!="+H(q.callback)+")return false;",
        "int heap=word(g,"+H(p.heap)+"-sp),used=word(g,base-16-sp),size=word(g,base-12-sp);",
        "if(heap<0x02000000||heap>base-16||(heap&3)!=0||(used&65535)!=1||size<5760||size>5791||(size&3)!=0)return false;",
        "int id="+H(p.holder)+"+2,at=(id&~3)-sp;",
        "if(!g.copyStackWordAvailable(at)||((g.copyStackWord(at)>>>((id&3)*8))&255)!=win)return false;",
        "int row="+H(p.arena)+"+12*win-sp,mem=word(g,row+8);",
        "if((word(g,row)>>>24)!=30||(word(g,row+4)&255)!=6||mem<0x02000000||mem>0x02040000-5760||(mem&3)!=0||mem<base+5760&&base<mem+5760)return false;",
        "int[] tile=BACKDROP[r[6]>>>5];for(int j=0;j<8;j++)g.ww(r[1]+4*j,g.readProvedCartWord(r[0]+4*j,tile[j]));",
        "return true;}"
    ];
}
function source(q,getter=null,text=null,render=null,backdrop=null){
    if(q?.kind!=="quest-log-action-callback")return null;
    const out=[
        "private static int word(Game g,int o){return g.copyStackWordAvailable(o)?g.copyStackWord(o):-1;}",
        "static int target(Game g,boolean tick){int[] r=g.R;int sp=r[13],p=tick?r[2]:r[4],link=tick?"+H(q.links[1])+":"+H(q.links[0])+";",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-32||sp>=0x03000000&&sp<=0x03008000-32)||",
        "r[0]!="+H(q.at)+"||r[14]!=link||word(g,4)!=link||word(g,16)!="+H(q.outer)+"||word(g,24)!="+H(q.invoke)+"||",
        "word(g,"+H(q.cell)+"-sp)!="+H(q.callback)+"||",
        "(tick?r[1]!="+H(q.table)+"||r[4]!="+H(q.event)+":r[1]!="+q.id+"||r[2]!="+H(q.table)+"))return -1;",
        "int repeat=recordRepeat(g,sp,p);if(repeat<0)return -1;",
        "if(tick){int live=word(g,"+H(q.event)+"-sp),count=live>>>16;",
        "if((live&255)!="+q.id+"||((live>>>8)&255)!=repeat||count<1||count>Math.max(1,repeat))return -1;}",
        "return g.readProvedCartWord(r[0],"+H(q.tag)+");}",
        "private static int recordRepeat(Game g,int sp,int p){",
        "int clock=word(g,"+H(q.clock)+"-sp),idx=(clock>>>8)&255;",
        "if(clock==-1||idx>31||word(g,"+H(q.counter)+"+4*idx-sp)!=p)return -1;",
        "int scene=word(g,"+H(q.scene)+"-sp),save=word(g,"+H(q.save)+"-sp);",
        "if(scene==-1||(scene&255)>3||save<0x02000000||save>0x02040000-0x3d68||(save&3)!=0)return -1;",
        "int delta=(scene&255)*"+H(q.stride)+",head=word(g,save+0x1300+delta-sp)&255,start=save+"+H(q.offset)+"+delta;",
        "if((head!=1&&head!=2)||(p&1)!=0||p<start||p>start+250)return -1;",
        "int raw=(word(g,(p&~3)-sp)>>>((p&2)*8))&0xffff,repeat=raw>>>12;",
        "if((raw&0xfff)!="+q.id+"||6+2*repeat>start+256-p)return -1;",
        "return repeat;}",
    ];
    if(getter)out.push(
        "static int width(Game g){int[] r=g.R;int sp=r[13],p=r[1],frame=word(g,16);",
        "boolean tick=frame=="+H(getter.tickReturn)+";",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-56||sp>=0x03000000&&sp<=0x03008000-56)||",
        "r[14]!="+H(getter.call)+"||r[0]!="+H(getter.at)+"||r[2]!="+H(getter.base)+"||r[4]!=(tick?"+H(q.event)+":p)||word(g,0)!=r[4]||",
        "(!tick&&frame!="+H(getter.startReturn)+")||word(g,24)!=(tick?"+H(q.links[1])+":"+H(q.links[0])+")||",
        "word(g,36)!="+H(q.outer)+"||word(g,44)!="+H(q.invoke)+"||word(g,"+H(q.cell)+"-sp)!="+H(q.callback)+")return -1;",
        "int repeat=recordRepeat(g,sp,p);if(repeat<0)return -1;",
        "int live=word(g,"+H(q.event)+"-sp),count=live>>>16;",
        "if(live==-1||r[3]!=count||(tick?((live&255)!="+q.id+"||((live>>>8)&255)!=repeat||count<1||count>Math.max(1,repeat)):count!=0))return -1;",
        "return g.readProvedCartByte(r[0],6);}");
    if(getter&&text)out.push(
        "static int textPointer(Game g){int[] r=g.R;int sp=r[13],frame=word(g,16);",
        "boolean tick=frame=="+H(getter.tickReturn)+";",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-56||sp>=0x03000000&&sp<=0x03008000-56)||",
        "r[0]!="+H(text.dest)+"||r[1]!="+H(text.base)+"||r[2]!="+H(text.base)+"||r[6]!=0||",
        "(!tick&&frame!="+H(getter.startReturn)+")||word(g,24)!=(tick?"+H(q.links[1])+":"+H(q.links[0])+")||",
        "word(g,36)!="+H(q.outer)+"||word(g,44)!="+H(q.invoke)+"||word(g,"+H(q.cell)+"-sp)!="+H(q.callback)+")return -1;",
        "int live=word(g,"+H(q.event)+"-sp),count=live>>>16,p=r[5]-4-2*count;",
        "if(live==-1||count>15||r[4]!=(tick?"+H(q.event)+":p)||word(g,0)!=r[4])return -1;",
        "int repeat=recordRepeat(g,sp,p);",
        "if(repeat<0||(tick?((live&255)!="+q.id+"||((live>>>8)&255)!=repeat||count<1||count>repeat):count!=0))return -1;",
        "int cell=r[5]+1,off=(cell&~3)-sp;",
        "if(!g.copyStackWordAvailable(off)||((g.copyStackWord(off)>>>((cell&3)*8))&255)!=0)return -1;",
        "return g.readProvedCartWord(r[1],"+H(text.ptr)+");}");
    if(getter&&text&&render)out.push(
        "private static int playbackVariant(Game g,int base,int p,int cursor,int savedR4){",
        "int frame=word(g,base+16),sp=g.R[13];boolean tick=frame=="+H(getter.tickReturn)+";",
        "if((!tick&&frame!="+H(getter.startReturn)+")||word(g,base)!=(tick?"+H(q.event)+":p)||word(g,base)!=savedR4||",
        "word(g,base+24)!=(tick?"+H(q.links[1])+":"+H(q.links[0])+")||word(g,base+36)!="+H(q.outer)+"||",
        "word(g,base+44)!="+H(q.invoke)+"||word(g,"+H(q.cell)+"-sp)!="+H(q.callback)+")return -1;",
        "int live=word(g,"+H(q.event)+"-sp),count=live>>>16,repeat=recordRepeat(g,sp,p);",
        "if(live==-1||repeat<0||count>15||cursor!=p+4+2*count||",
        "(tick?((live&255)!="+q.id+"||((live>>>8)&255)!=repeat||count<1||count>repeat):count!=0))return -1;",
        "int off=((cursor+1)&~3)-sp;",
        "return g.copyStackWordAvailable(off)?(g.copyStackWord(off)>>>(((cursor+1)&3)*8))&255:-1;}",
        "private static int eventRecord(Game g,int sp){int clock=word(g,"+H(q.clock)+"-sp),idx=(clock>>>8)&255;",
        "return clock==-1||idx>31?-1:word(g,"+H(q.counter)+"+4*idx-sp);}",
        "static int renderField(Game g,int site){int[] r=g.R;int sp=r[13],p=eventRecord(g,sp);",
        "if((sp&3)!=0||p<0||r[6]!=0||r[14]!="+H(render.copyReturn)+"||playbackVariant(g,0,p,r[5],r[4])!=0)return -1;",
        "if(site==0&&r[0]=="+H(render.classAt)+"&&r[1]==r[0]||site==1&&r[0]=="+H(render.output)+"&&r[1]=="+H(render.classAt)+"&&r[2]=="+H(render.descBase)+")",
        "return g.readProvedCartByte(r[1],3);",
        "if(site==2&&r[0]=="+H(render.output)+"&&r[1]=="+H(render.descAt)+"&&r[2]=="+H(render.descBase)+")",
        "return g.readProvedCartWord(r[1],"+H(render.template)+");return -1;}",
        "private static final int[] RECAP_GLYPHS={"+render.glyphs.join(",")+"};",
        "static int renderGlyph(Game g,boolean operand){int[] r=g.R;int sp=r[13],i=r[5]-"+H(render.template)+",p=eventRecord(g,sp);",
        "if((sp&3)!=0||p<0||r[6]!=0||i<0||i>RECAP_GLYPHS.length+2||word(g,8)!="+H(render.expandReturn)+"||",
        "playbackVariant(g,12,p,word(g,4),word(g,0))!=0)return -1;",
        "int name=word(g,"+H(render.save2)+"-sp),len=-1;",
        "if(name<0x02000000||name>0x02040000-8||(name&3)!=0)return -1;",
        "for(int k=0;k<8;k++){int at=(name+(k&~3))-sp;",
        "if(!g.copyStackWordAvailable(at))return -1;int c=(g.copyStackWord(at)>>>((k&3)*8))&255;",
        "if(c==255){len=k;break;}if(c>246)return -1;}",
        "if(len<0||r[4]!="+H(render.output)+"+(i>1?len+i-2:0)||operand!=(i==1))return -1;",
        "int v=i==0?253:i==1?1:i==RECAP_GLYPHS.length+2?255:RECAP_GLYPHS[i-2];",
        "return g.readProvedCartByte(r[5],v);}");
    if(render&&backdrop)out.push(...backdropSource(q,backdrop));
    return out.join("\n");
}
module.exports={prepare,prepareGetter,prepareText,prepareRender,prepareBackdrop,nominate,source};
