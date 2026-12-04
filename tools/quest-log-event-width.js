"use strict";
const sceneTable=require("./quest-log-scene-table"),R=0x08000000,H=v=>"0x"+v.toString(16);
const over=(a,n,b,m)=>a<b+m&&b<a+n;
// One native playback size reader; no adjacent lane/callers, no renderer
// or replay action ownership, and no writes to counter or script cursor.
function prepare(rom,{entry,name,dispatch}={},isProtected=()=>false,priorProtected=isProtected){
    if(dispatch?.kind!=="quest-log-scene-event-table"||typeof isProtected!=="function"||typeof priorProtected!=="function")return null;
    const known=sceneTable.prepare(rom,{entry,name},priorProtected);
    if(!known||JSON.stringify(known)!==JSON.stringify(dispatch))return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n;
    const h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),b=p=>rom.readUInt8(p-R);
    const eq=(p,a)=>!(p&1)&&fit(p,2*a.length)&&a.every((v,i)=>v===null||h(p+2*i)===v);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    const owner=dispatch.targets[4]&~1,counter=lit(owner+4,5),reader=bl(owner+10);
    if(!counter||counter.v<0x02000000||counter.v>0x02040000-128||(counter.v&3)||
        !eq(owner,[0x4648,0x0081,null,0x1949,0x1c20])||
        !eq(owner+14,[0x1c04,0x4649,0x2900,0xd102,0x6828])||!fit(bl(owner+24),2)||
        !eq(owner+28,[0x4648,0x3001,0x0400,0x0c00,0x4681])||
        !eq(reader,[0xb530,0x1c03,0x1c0d,0x8819,null,0x4008,0x1c02,0x0b0c,0x2a21,0xd100,0x2400,
            0x1ed0,0x0400,0x0c00,0x2827,0xd80d,0x602b,null,0x1810,0x7800,0x1f01,
            0x4361,0x1840,0x1818,0xe005])||
        !eq(reader+60,[0x2000,0xbc30,0xbc02,0x4708]))return null;
    const limit=lit(reader+8,0),base=lit(reader+34,0);
    if(limit?.v!==dispatch.eventMask||!base||(base.v&3))return null;
    const lower=3,upper=42,begin=base.v+lower,n=upper-lower+1;
    const spans=[[owner,38],[reader,68],[dispatch.table,168],[dispatch.reader,88],
        [counter.at,4],[limit.at,4],[base.at,4]];
    if(!fit(begin,n)||
        spans.some(([a,m])=>over(begin,n,a,m))||
        [[dispatch.scene,1],[dispatch.buffer,256]].some(([a,m])=>over(counter.v,128,a,m)))return null;
    const stockSizes=Array.from({length:n},(_,i)=>b(begin+i));
    // Width 2 is a header-only special terminator. Validate each original
    // slot, reject odd/zero/impossible widths instead of interpreting bytes.
    if(stockSizes.some(v=>v<2||v>32||(v&1))||stockSizes.filter(v=>v===2).length!==1)return null;
    // The native instruction reads one lane. A separate role may protect
    // another lane in this schema: do not publish it or reject clean lanes.
    const sizes=stockSizes.map((v,i)=>isProtected(begin+i,1)===false?v:-1);
    if(!sizes.some(v=>v>0))return null;
    return {kind:"quest-log-event-width",owner,reader,site:reader+38,destinationReg:0,
        base:base.v,lower,upper,sizes,repeatClearedId:33,counter:counter.v,
        stack:[[8,(owner+14)|1],...dispatch.stack.map(([off,v])=>[off+12,v])],dispatch:known};
}
function source(q){
    if(q?.kind!=="quest-log-event-width")return null;
    const d=q.dispatch;
    return [
        "private static boolean word(Game g,int o,int v){return g.copyStackWordAvailable(o)&&g.copyStackWord(o)==v;}",
        "private static int ram(Game g,int sp,int a){return g.copyStackWordAvailable(a-sp)?g.copyStackWord(a-sp):-1;}",
        "private static final int[] SIZE={"+q.sizes.join(",")+"};",
        "static int width(Game g){int[] r=g.R;int sp=r[13],p=r[3],id=r[2],index=r[9];",
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-68||sp>=0x03000000&&sp<=0x03008000-68)||"+
            "id<"+q.lower+"||id>"+q.upper+"||r[0]!="+H(q.base)+"+id||r[8]!="+H(d.buffer)+"||"+
            "index<0||index>31||r[7]<0||r[7]>31||r[5]!="+H(q.counter)+"+4*index)return -1;",
        "if(!word(g,0,p)||!("+q.stack.map(([o,v])=>"word(g,"+o+","+H(v)+")").join("&&")+"))return -1;",
        "int raw=ram(g,sp,"+H(d.scene)+"),s=ram(g,sp,"+H(d.stage)+"),b=ram(g,sp,"+H(d.save)+");",
        "if(raw==-1||(s&255)!=1||b<0x02000000||b>0x02040000-0x3d68||(b&3)!=0)return -1;",
        "int n=raw&255;if(n>3)return -1;",
        "int head=b+0x1300+"+H(d.stride)+"*n,start=b+"+H(d.offset)+"+"+H(d.stride)+"*n;",
        "if((p&1)!=0||p<start||p>start+254)return -1;",
        "int kind=ram(g,sp,head)&255;if(kind!=1&&kind!=2)return -1;",
        "int token=ram(g,sp,p&~3);if(token==-1)return -1;",
        "token=(token>>>((p&2)*8))&65535;int repeat=id=="+q.repeatClearedId+"?0:token>>>12;",
        "if((token&"+H(d.eventMask)+")!=id||r[1]!=token||r[4]!=repeat||ram(g,sp,r[5])!=p)return -1;",
        "int bytes=SIZE[id-"+q.lower+"],extent=bytes+(bytes-4)*repeat;",
        "if(bytes<2||bytes==2&&repeat!=0||extent<2||extent>start+256-p)return -1;",
        "return g.readProvedCartByte(r[0],bytes);}",
    ].join("\n");
}
module.exports={prepare,source};
