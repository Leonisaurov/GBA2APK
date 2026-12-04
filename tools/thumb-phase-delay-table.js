"use strict";
const ROM=0x08000000,over=(a,n,b,m)=>a<b+m&&b<a+n;
const hex=n=>"0x"+(n>>>0).toString(16);

// A pair of independently closed phase tables selects the same four
// signed durations. Admit only the original indexed load, not the data
// on either side of the small timing table or alternative copy sites.
function prove(rom,phases,isProtected=()=>false){
    if(!phases?.sites||!phases?.banks||typeof isProtected!=="function")return [];
    const fit=(a,n)=>Number.isInteger(a)&&Number.isInteger(n)&&n>0&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM);
    const eq=(a,v)=>!(a&1)&&fit(a,2*v.length)&&v.every((x,i)=>h(a+2*i)===x);
    const bl=a=>fit(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    const lit=(p,i)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|i<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fit(at,4)?{at,value:w(at)}:null;
    };
    const out=[];
    for(const [site,f] of phases.sites){
        if(!f.provedPhase||f.phaseCount!==5||f.baseRegister!==3||f.reg!==2||f.address!==2)continue;
        const start=site-12,base=f.base,peer=start+0x140,other=phases.sites.get(peer+12),
            one=phases.banks.get(base),two=phases.banks.get(base+20);
        if(!other?.provedPhase||other.phaseCount!==7||other.base!==base+20||other.baseRegister!==3||
            other.reg!==2||other.address!==2||one?.length!==5||two?.length!==7||!fit(base,48))continue;
        if(one.some((t,i)=>!(t&1)||w(base+4*i)!==t)||two.some((t,i)=>!(t&1)||w(base+20+4*i)!==t))continue;
        const a=one[2]-1,b=two[2]-1,first=lit(a+16,4),next=lit(b+14,5),rng=bl(a+18),write=bl(a+38);
        if(a!==start+96||b!==peer+96||!first||!next||first.value!==next.value||
            bl(b+16)!==rng||bl(b+36)!==write||
            !eq(rng,[0x4a04,0x6811,0x4804,0x4348,0x4904,0x1840,0x6010,0x0c00,0x4770])||
            !eq(write,[0x8681,0x4770])||
            !eq(a,[0xb5f0,0x1c06,0x1c0f])||!eq(a+10,[0x0600,0x2800,0xd012])||
            !eq(a+22,[0x2503,0x1c29,0x4001,0x0049,0x1909,0x2000,0x5e09,0x1c38])||
            !eq(b,[0xb570,0x1c0e])||!eq(b+8,[0x0600,0x2800,0xd012])||
            !eq(b+20,[0x2403,0x1c21,0x4001,0x0049,0x1949,0x2000,0x5e09,0x1c30]))continue;
        const source=first.value;
        if(!fit(source,8)||(source&1)||isProtected(source,8)!==false||
            [[a,68],[b,60],[rng,18],[write,4],[base,48],[first.at,4],[next.at,4],
                [start,32],[peer,32]].some(([p,n])=>over(source,8,p,n)))continue;
        const values=Array.from({length:4},(_,i)=>h(source+2*i));
        // Positive strictly increasing delays written to the native
        // s16 countdown. Values are not tied to one game's addresses.
        if(values.some((x,i)=>x===0||x>0x7fff||i&&x<=values[i-1]))continue;
        out.push({site:a+34,baseReg:4,link:(a+22)|1,source,values},
            {site:b+32,baseReg:5,link:(b+20)|1,source,values});
    }
    return out;
}

function emit(p){
    if(!p||![4,5].includes(p.baseReg)||!Number.isInteger(p.link)||!(p.link&1)||
        !Number.isInteger(p.source)||(p.source&1)||p.values?.length!==4||
        p.values.some(x=>!Number.isInteger(x)||x<=0||x>0x7fff))return null;
    const fallback="R[1]=g.ldrsh(R[1]+R[0]);";
    const cases=p.values.map((v,i)=>"case "+hex(p.source+2*i)+":R[1]=(short)g.readProvedCartHalf(R[1],"+v+");break;").join("");
    return "if(R[0]==0&&R["+p.baseReg+"]=="+hex(p.source)+"&&R[14]=="+hex(p.link)+"){switch(R[1]){"+
        cases+"default:"+fallback+"break;}}else{"+fallback+"}";
}
module.exports={prove,emit};
