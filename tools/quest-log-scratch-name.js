"use strict";
const R=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n,hex=x=>"0x"+x.toString(16);
// Independent Quest Log phase-zero recovery only. This is the species
// literal of a temporary 104-byte allocation, not a persisted party row.
function prepare(rom,entry,isProtected){
    const fit=(p,n)=>Number.isInteger(p)&&n>0&&p>=R+0xc0&&p<=R+rom.length-n;
    const h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),b=p=>rom.readUInt8(p-R);
    const eq=(p,v)=>!(p&1)&&fit(p,v.length*2)&&v.every((x,i)=>h(p+2*i)===x);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,v:w(at)}:null;
    };
    if(typeof isProtected!=="function"||!eq(entry,[0xb500]))return null;
    const stage=lit(entry+2,0),loop=bl(entry+4),dispatch=bl(loop+6),table=lit(dispatch+14,1);
    if(!stage||stage.v<0x03000000||stage.v>0x03007ffc||(stage.v&3)||
        !eq(loop,[0xb510,0x1c04,0x1c20])||!eq(loop+10,[0x2800,0xd0fa,0xbc10,0xbc01,0x4700])||
        !eq(dispatch,[0xb510,0x1c04,0x7820,0x280a,0xd900,0xe07c,0x0080])||
        !eq(dispatch+16,[0x1840,0x6800,0x4687])||!table||!fit(table.v,44)||(table.v&3))return null;
    const arm=w(table.v),scratch=bl(arm+16),alloc=bl(scratch+12),create=bl(scratch+36),box=bl(create+66);
    if(!fit(arm,30)||(arm&1)||arm!==table.v+44||
        ![0,4,8,12,16,20].every(i=>fit(bl(arm+i),2))||!eq(arm+24,[0x0600,0x0e00,0x2802])||
        !eq(scratch,[0xb5f0,0x464f,0x4646,0xb4c0,0xb085,0x2068])||!fit(alloc,2)||
        !eq(scratch+16,[0x4681,0x2000,0x9000,0x9001,0x9002,0x9003,0x4648,0x2113,0x2201,0x2320])||
        !eq(scratch+410,[0x4648])||!fit(bl(scratch+412),2)||
        !eq(scratch+416,[0xb005,0xbc18,0x4698,0x46a1,0xbcf0,0xbc01,0x4700])||
        !eq(create,[0xb5f0,0x4647,0xb480,0xb087,0x4680,0x1c0e])||
        !eq(create+56,[0x4640,0x1c31,0xaa04,0x7812,0x9b06])||
        !eq(box,[0xb5f0,0x4657,0x464e,0x4645,0xb4e0,0xb088,0x1c07])||
        !eq(box+18,[0x250e,0x446d,0x8029]))return null;
    const calls=[];
    for(let p=box+14;p<box+384&&fit(p,18);p+=2)
        if(eq(p,[0x4668,0x89c1])&&eq(p+8,[0x1c38,0x2102,0x466a])&&fit(bl(p+4),74)&&fit(bl(p+14),2))
            calls.push(p);
    if(calls.length!==1)return null;
    const call=calls[0],fn=bl(call+4),pool=lit(fn+16,7);
    if(!pool||pool.at!==fn+28||!eq(fn,[0xb5f0,0x1c06,0x0409,0x0c0d,0x2100,0x20ce,0x0040,0x4684,0x4f02,
        0x200b,0x4368,0x19c3,0x1c32,0xe004])||
        !eq(fn+32,[0x3301,0x3201,0x3101,0x1874,0x2909,0xdc09,0x4565,0xd902,0x19c8,0x7800,0xe000,
            0x7818,0x7010,0x7820,0x28ff,0xd1ef,0x20ff,0x7020,0xbcf0,0xbc01,0x4700]))return null;
    const base=pool.v,id=h(scratch+30)&255,at=base+11*id,bytes=[];
    if(!fit(base,11)||!fit(at,11)||isProtected(at,11)!==false||
        [[entry,40],[loop,20],[dispatch,28],[table.at,4],[table.v,44],[arm,30],[scratch,430],[alloc,2],[create,112],
            [box,384],[fn,74]].some(([p,n])=>over(at,11,p,n)))return null;
    for(let i=0;i<10;i++){
        const v=b(at+i);bytes.push(v);
        if(v===255)break;
        if(v>246)return null;
    }
    if(bytes.length<2||bytes.at(-1)!==255&&(bytes.length!==10||b(at+10)!==255))return null;
    return {kind:"quest-log-scratch-species-name",site:fn+54,name:"questLogScratchName"+entry.toString(16),base,id,at,bytes,
        stage:stage.v,targets:[entry|1,loop|1,dispatch|1,arm|1,scratch|1,create|1,box|1,fn|1],
        returns:[(call+8)|1,(create+70)|1,(scratch+40)|1,(arm+20)|1,(loop+10)|1,(entry+8)|1]};
}
function source(q){
    if(q?.kind!=="quest-log-scratch-species-name")return null;
    const levels=[16,80,132,180,188,196],links=q.returns.map(hex);
    return [
        `static int ${q.name}(Game g,int p){int[] r=g.R;int sp=r[13],dst=r[6],i=r[1];`,
        "if((sp&3)!=0||!(sp>=0x02000000&&sp<=0x02040000-200||sp>=0x03000000&&sp<=0x03008000-200)||",
        `dst!=sp+20||i<0||i>=${q.bytes.length}||r[2]!=dst+i||r[4]!=dst+i||r[3]!=p||r[12]!=412||r[7]!=${hex(q.base)}||`,
        `r[14]!=${links[0]}||p!=${hex(q.at)}+i||r[5]!=${q.id}||!g.copyStackWordAvailable(32)||g.ldrh(dst+14)!=${q.id})return -1;`,
        ...levels.map((o,k)=>`if(!g.copyStackWordAvailable(${o})||g.copyStackWord(${o})!=${links[k]})return -1;`),
        "if(!g.copyStackWordAvailable(12)||!g.copyStackWordAvailable(56))return -1;",
        "int heap=g.copyStackWord(12);if((heap&3)!=0||heap<0x02000000||heap>0x02040000-104||heap!=g.copyStackWord(56))return -1;",
        `return g.readProvedCartByte(p,new int[]{${q.bytes.join(",")}}[i]);}`
    ].join("\n");
}
module.exports={prepare,source};
