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
function source(q,getter=null){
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
    return out.join("\n");
}
module.exports={prepare,prepareGetter,nominate,source};
