"use strict";
const R=0x08000000,X=n=>"0x"+(n>>>0).toString(16),over=(a,n,b,m)=>a<b+m&&b<a+n;
// Only the observed primary type (row 0, column 1). Phase 2/3 use another
// vector entirely; its contents and any callback data are not read here.
const TYPE=11;
function prove(rom,{child,targets},fence){
    if(!(child&1)||targets?.length!==4||typeof fence!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        eq=(p,v)=>fit(p,2*v.length)&&v.every((x,i)=>h(p+2*i)===x),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?{at,v:w(at)}:null;
        };
    const a=targets[0]-1,b=targets[1]-1,vec=lit(a+18,1),re=lit(b+4,1),
        arena=lit(child-1+8,2),cell=vec?.v+4*TYPE;
    if(!vec||!re||vec.v!==re.v||(vec.v&3)||!fit(vec.v,4)||!fit(cell,4)||fence(cell,4)!==false||
       [[a,80],[b,50],[vec.at,4],[re.at,4]].some(([p,n])=>over(cell,4,p,n))||
       !eq(a,[0xb510,0x1c04])||!eq(b,[0xb510,0x1c04])||
       !eq(a+20,[0x220a,0x5ea0,0x0080,0x1840,0x6800,0x2800,0xd10c])||
       !eq(a+60,[0x2104])||!eq(b+6,[0x220a,0x5ea0,0x0080,0x1840,0x6800])||
       !fit(bl(a+62),2)||!fit(bl(b+16),2))return null;
    const target=w(cell),p=target-1;
    if(!(target&1)||targets.includes(target)||!fit(p,80)||over(cell,4,p,80)||
       !eq(p,[0xb510,0xb081,0x0600,0x0e00,0x1c04])||!arena||lit(p+10,1)?.v!==arena.v||
       !eq(p+12,[0x00a0,0x1900,0x00c0,0x1841,0x890a,0x2308,0x5ec8,0x2800,0xd10c,0x1c50,0x8108])||
       !eq(p+34,[0x2002,0x9000,0x2000,0x2100,0x2202,0x2302])||!fit(bl(p+46),2)||
       !eq(p+50,[0xe009])||!fit(bl(p+56),2)||!eq(p+60,[0x0600,0x2800,0xd002,0x1c20])||
       !fit(bl(p+68),2)||!eq(p+72,[0xb001,0xbc10,0xbc01,0x4700]))return null;
    return {vec:vec.v,cell,target,type:TYPE,readers:[{site:a+28,phase:0},{site:b+14,phase:1}]};
}
function nominate(rom,roots){
    if(!Array.isArray(roots)||roots.length!==6)return [];
    const q=prove(rom,{child:roots[1],targets:roots.slice(2)},()=>false);
    return q?[q.target]:[];
}
function prepare(rom,phases,fence=()=>false){
    if(phases?.kind!=="trainer-transition-phase-destinations"||phases.lut?.values?.[1]!==TYPE)return null;
    const q=prove(rom,phases,fence);
    return q&&{...q,kind:"trainer-transition-primary-type",phases};
}
function source(q,owner){
    if(q?.kind!=="trainer-transition-primary-type"||typeof owner!=="string"||!owner)return null;
    const p=q.phases,[a,b]=q.readers;
    return [
        "static int nativePrimaryTransitionType(Game g,int p,int site){int[] r=g.R;int row=r[4],sp=r[13],i=row-"+X(p.arena)+";",
        "if((sp&3)!=0||i<0||i>=640||i%40!=0||p!="+X(q.cell)+"||r[0]!=p||r[1]!="+X(q.vec)+"||r[2]!=10||r[5]!="+X(p.table)+"||!("+owner+"))return -1;",
        "if(!g.copyStackWordAvailable(0)||g.copyStackWord(0)!=row||!g.copyStackWordAvailable(4)||g.copyStackWord(4)!="+X((p.site+8)|1)+
        "||!g.copyStackWordAvailable(8)||g.copyStackWord(8)!=row||!g.copyStackWordAvailable(12)||g.copyStackWord(12)!="+X(p.arena)+
        "||!g.copyStackWordAvailable(16)||g.copyStackWord(16)!="+X(p.caller)+")return -1;",
        "if(g.rw("+X(p.main+4)+")!="+X(p.screen)+"||g.rw(row)!="+X(p.child)+"||g.rb(row+4)!=1||g.rb(row+7)!=2||g.rh(row+10)!="+q.type+")return -1;",
        "if(!((site=="+X(a.site)+"&&g.rh(row+8)==0)||(site=="+X(b.site)+"&&g.rh(row+8)==1)))return -1;",
        "int parents=0,children=0;for(int n=0;n<16;n++){int t="+X(p.arena)+"+40*n;if(g.rb(t+4)!=1)continue;",
        "int cb=g.rw(t);if(cb=="+X(p.child)+"&&++children!=1)return -1;",
        "if(cb=="+X(p.parent)+"&&(g.rb(t+7)!=1||g.rh(t+8)!=1||g.rh(t+10)!="+q.type+"||++parents!=1))return -1;}",
        "return parents==1&&children==1?g.readProvedCartWord(p,"+X(q.target)+"):-1;}"
    ].join("\n");
}
module.exports={prepare,source,nominate};
