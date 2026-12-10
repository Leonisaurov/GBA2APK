"use strict";
const BASE=0x08000000;
// Explicit candidate caller window is only a scan bound, not authority.
// Authenticate each loop, its bounds and its Thumb-only returning targets.
function inspect(rom,from,to) {
    if(!Number.isInteger(from)||!Number.isInteger(to)||(from|to)&1||from<0xc0||to>rom.length||
        to<=from||to-from>512)return [];
    const valid=(a,n)=>a>=0xc0&&a+n<=rom.length;
    const h=p=>valid(p,2)?rom.readUInt16LE(p):-1;
    const word=p=>valid(p,4)&&!(p&3)?rom.readUInt32LE(p):null;
    const literal=(p,r)=>(h(p)&0xff00)===(0x4800|r<<8)?word(((p+4)&~3)+4*(h(p)&255)):null;
    const sx=(n,b)=>n<<(32-b)>>(32-b);
    const conditional=(p,op)=> (h(p)&0xff00)===op?p+4+2*sx(h(p)&255,8):-1;
    const jump=p=>(h(p)&0xf800)===0xe000?p+4+2*sx(h(p)&2047,11):-1;
    const bl=p=>(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+(sx(h(p)&2047,11)<<12)+2*(h(p+2)&2047):-1;
    const span=(p,n,a,b)=>p<b&&a<p+n;
    function leaf(q){
        // Only a local load/shift/add/store of one canonical word and BX LR.
        // No calls, sp/callee-saved writes, control escape, ROM stores, MMIO.
        const l=h(q),base=(l>>>8)&7;if((l&0xf800)!==0x4800||base>3)return false;
        const addr=literal(q,base),load=h(q+2),r=load&7,shift=h(q+4),add=h(q+6);
        return addr!==null&&!(addr&3)&&((addr>=0x02000000&&addr<0x02040000)||
            (addr>=0x03000000&&addr<0x03007ffc))&&r<=3&&r!==base&&
            load===(0x6800|base<<3|r)&&shift===(0x0100|r<<3|r)&&
            ((add&0xff00)===(0x3000|r<<8)||(add&0xfe3f)===(0x1c00|r<<3|r))&&
            h(q+8)===(0x6000|base<<3|r)&&h(q+10)===0x4770;
    }
    const plans=[];
    for(let site=from+8;site+8<=to;site+=2){
        const ldm=h(site),thunk=bl(site+2);
        if(thunk<from||thunk>=to||h(thunk)!==0x4700&&h(thunk)!==0x4718)continue;
        const cmp=jump(site+6);if(cmp<from||cmp>=site)continue;
        let reg,cur,endReg,lo,hi,definition;
        if(ldm===0xcd08&&h(thunk)===0x4718&&h(cmp+2)===0x429d&&conditional(cmp+4,0xd300)===site){
            reg=3;cur=5;endReg=3;
            hi=literal(cmp,endReg);
            // In this form each iteration reloads the bound. Before the
            // first compare there may be low-register stores, never a
            // second definition of the cursor or an intervening branch.
            definition=cmp-2;
            while(definition>=from&&definition>=cmp-12&&
                  (h(definition)&0xf800)===0x6000)definition-=2;
            lo=literal(definition,cur);
        }else if(ldm===0xce01&&h(thunk)===0x4700&&cmp+4===site&&h(cmp)===0x42ae&&
                conditional(cmp+2,0xd200)===site+8){
            reg=0;cur=6;endReg=5;
            definition=cmp-4;
            hi=literal(definition,endReg);lo=literal(definition+2,cur);
        }else continue;
        if(lo===null||hi===null||((lo|hi)&3)||lo>=hi||hi-lo>128||!valid(lo-BASE,hi-lo)||
            span(lo-BASE,hi-lo,from,to))continue;
        const rows=[];
        for(let p=lo-BASE;p<hi-BASE;p+=4){
            const target=word(p),code=(target&~1)-BASE;
            if(target===null||!(target&1)||!valid(code,12)||span(code,12,from,to)||
                span(code,12,lo-BASE,hi-BASE)||!leaf(code))break;
            rows.push(target);
        }
        if(rows.length!==(hi-lo)/4)continue;
        if(plans.some(p=>p.lo<hi&&lo<p.hi))return [];
        plans.push({site:BASE+site,compare:BASE+cmp,thunk:BASE+thunk,
            returnAt:BASE+site+6,reg,cur,endReg,lo,hi,rows});
        if(plans.length>8)return [];
    }
    if(plans.some(p=>p.rows.some(r=>plans.some(q=>span((r&~1)-BASE,12,q.lo-BASE,q.hi-BASE)))))return [];
    return plans;
}
function java(plan){
    const {site,reg,cur,endReg,lo,hi,rows}=plan;
    // Exact slot, no alignment rounding, bounds still live, and the
    // unsigned CMP must have produced C=0. Store only at this proven load.
    return `if(R[${endReg}]!=${hi}||g.cond(0x2))g.unsupported("constructor bound not proved"); switch(R[${cur}]){`+
        rows.map((v,i)=>`case ${lo+4*i}: R[${reg}]=${v}; break;`).join("")+
        `default: g.unsupported("constructor slot not proved");} R[${cur}]+=4;`;
}
module.exports={inspect,java};
