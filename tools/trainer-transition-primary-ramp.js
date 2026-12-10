"use strict";
const R=0x08000000,X=n=>"0x"+(n>>>0).toString(16),over=(p,n,q,m)=>p<q+m&&q<p+n;
// Detached two-phase palette coefficient scheduler. No palette entries,
// time constants, or secondary transition graphics are admitted here.
function prove(rom,{target,child},fence){
    if(!(target&1)||!(child&1)||typeof fence!=="function")return null;
    const fit=(p,n)=>Number.isInteger(p)&&p>=R+0xc0&&p<=R+rom.length-n,
        h=p=>rom.readUInt16LE(p-R),w=p=>rom.readUInt32LE(p-R),
        eq=(p,v)=>fit(p,2*v.length)&&v.every((x,i)=>h(p+2*i)===x),
        bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
            p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1,
        lit=(p,r)=>{
            if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
            const at=((p+4)&~3)+4*(h(p)&255);return fit(at,4)?{at,v:w(at)}:null;
        };
    const t=target-1,start=bl(t+46),poll=bl(t+56),alloc=bl(start+46),
        tag=lit(start+40,0),arena=lit(start+54,2),c=tag?.v-1,bank=lit(c+6,5);
    if(!eq(t+24,[0x5ec8,0x2800,0xd10c,0x1c50,0x8108])||
       !eq(t+34,[0x2002,0x9000,0x2000,0x2100,0x2202,0x2302])||!eq(t+50,[0xe009])||
       !eq(t+60,[0x0600,0x2800,0xd002,0x1c20])||
       !eq(start,[0xb570,0x4646,0xb440,0xb081,0x4680,0x1c0c,0x1c15,0x1c1e,0x9b06])||
       !eq(start+18,[0x0400,0x0c00,0x4680,0x0424,0x0c24,0x042d,0x0c2d,0x0436,0x0c36,0x041b,0x0c1b])||
       !eq(start+42,[0x2103,0x9300])||!eq(start+50,[0x0600,0x0e00])||
       !eq(start+56,[0x0081,0x1809,0x00c9,0x1889,0x4640,0x8148,0x818c,0x81cd,0x820e,0x9b00,0x824b,0x8288])||
       !tag||!(tag.v&1)||!arena||lit(alloc+10,7)?.v!==arena.v||lit(child-1+8,2)?.v!==arena.v||
       !eq(alloc+20,[0x7920,0x2800,0xd112,0x6022,0x71e1])||
       !eq(poll,[0xb500])||lit(poll+2,0)?.v!==tag.v||!fit(bl(poll+4),2)||
       !eq(poll+8,[0x0600,0x0e00,0x28ff,0xd003,0x2000,0xe002])||
       !eq(c,[0xb530,0x0600,0x0e00])||lit(c+8,2)?.v!==arena.v||
       !eq(c+10,[0x0081,0x1809,0x00c9,0x188c,0x2108,0x5e60,0x0080,0x1940,0x6801,0x1c20])||
       !eq(bl(c+30),[0x4708])||bl(c+30)!==bl(child-1+30)||
       !eq(c+34,[0x0600,0x2800,0xd1f4,0xbc30,0xbc01,0x4700])||
       !bank||(bank.v&3)||!fit(bank.v,8)||fence(bank.v,8)!==false||
       [[c,46],[bank.at,4],[t,80],[start,92],[poll,30]].some(([p,n])=>over(bank.v,8,p,n)))return null;
    const up=w(bank.v),down=w(bank.v+4),a=up-1,b=down-1,mix=bl(a+56),lookup=bl(poll+4),destroy=bl(t+68);
    if(!(up&1)||!(down&1)||up===down||!fit(a,86)||!fit(b,210)||
       [[a,86],[b,210]].some(([p,n])=>over(p,n,bank.v,8))||
       !eq(a,[0xb510,0x1c04,0x8aa1,0x2214,0x5ea0,0x2800,0xd004,0x1e48,0x82a0])||
       !eq(a+24,[0x8960,0x82a0,0x8a20,0x8ae1,0x1840,0x82e0,0x0400,0x1400,0x2810,0xdd01,0x2010,0x82e0])||
       !eq(a+60,[0x2216,0x5ea0,0x280f,0xdd04,0x8920,0x3001,0x8120,0x89a0,0x82a0,0x2000,0xbc10,0xbc02,0x4708])||
       !eq(b,[0xb510,0x1c04,0x8aa1,0x2214,0x5ea0,0x2800,0xd004,0x1e48,0x82a0])||
       !eq(b+24,[0x89a0,0x82a0,0x8ae0,0x8a61,0x1a40,0x82e0,0x0400,0x2800,0xda01,0x2000,0x82e0])||
       !fit(mix,2)||bl(b+54)!==mix||!eq(b+58,[0x2016,0x5e21,0x2900,0xd115,0x89e0,0x3801,0x81e0,0x0400,0x2800,0xd10c])||
       lit(b+78,0)?.v!==tag.v||bl(b+80)!==lookup||bl(b+88)!==destroy||
       !eq(b+104,[0x8960,0x82a0,0x8121,0x2000,0xbc10,0xbc02,0x4708]))return null;
    return {target,arena:arena.v,callback:tag.v,bank:bank.v,site:c+26,targets:[up,down]};
}
function nominate(rom,primary,phaseRoots){
    const q=primary?.length===1&&phaseRoots?.length===6&&prove(rom,{target:primary[0],child:phaseRoots[1]},()=>false);
    return q?[q.callback,...q.targets]:[];
}
function prepare(rom,primary,fence=()=>false){
    if(primary?.kind!=="trainer-transition-primary-type"||primary.type!==11)return null;
    const q=prove(rom,{target:primary.target,child:primary.phases.child},fence);
    return q&&{...q,kind:"trainer-transition-primary-ramp",primary};
}
function source(q,owner){
    if(q?.kind!=="trainer-transition-primary-ramp"||typeof owner!=="string"||!owner)return null;
    const pp=q.primary,p=pp.phases;
    return [
        "static int nativePrimaryRampPhase(Game g,int p){int[] r=g.R;int row=r[4],sp=r[13],i=row-"+X(q.arena)+";",
        "if((sp&3)!=0||i<0||i>=640||i%40!=0||r[0]!=p||r[5]!="+X(q.bank)+"||!("+owner+"))return -1;",
        "if(!g.copyStackWordAvailable(0)||g.copyStackWord(0)!=row||!g.copyStackWordAvailable(4)||g.copyStackWord(4)!="+X(q.arena)+
        "||!g.copyStackWordAvailable(8)||g.copyStackWord(8)!="+X(p.caller)+")return -1;",
        "if(g.rw("+X(p.main+4)+")!="+X(p.screen)+"||g.rw(row)!="+X(q.callback)+"||g.rb(row+4)!=1||g.rb(row+7)!=3)return -1;",
        "int phase=g.rh(row+8),cycles=g.rh(row+14);if(phase>1||p!="+X(q.bank)+"+4*phase||cycles<1||cycles>2||g.rh(row+22)>16||"+
            "g.rh(row+10)!=0||g.rh(row+12)!=0||g.rh(row+16)!=2||g.rh(row+18)!=2)return -1;",
        "int a=0,b=0,c=0,d=0;for(int n=0;n<16;n++){int t="+X(q.arena)+"+40*n;if(g.rb(t+4)!=1)continue;",
        "int cb=g.rw(t);if(cb=="+X(q.callback)+"&&++d!=1)return -1;",
        "if(cb=="+X(q.target)+"&&(g.rb(t+7)!=4||g.rh(t+8)!=1||++c!=1))return -1;",
        "if(cb=="+X(p.child)+"&&(g.rb(t+7)!=2||g.rh(t+8)!=1||g.rh(t+10)!="+pp.type+"||++b!=1))return -1;",
        "if(cb=="+X(p.parent)+"&&(g.rb(t+7)!=1||g.rh(t+8)!=1||g.rh(t+10)!="+pp.type+"||++a!=1))return -1;}",
        "if(a!=1||b!=1||c!=1||d!=1)return -1;",
        "return g.readProvedCartWord(p,phase==0?"+X(q.targets[0])+":"+X(q.targets[1])+");}"
    ].join("\n");
}
module.exports={prepare,nominate,source};
