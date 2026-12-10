"use strict";
const find=require("./halfword-candidates");
const BASE=0x08000000, HEADER=0xc0;

// An event actor's signed halfword selects one of three phases. Prove
// the complete init -> wait -> cleanup chain and use the next independently
// dispatched catalog to confirm (not infer) the allocation boundary.
function prepare(rom){
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>p>=HEADER&&p+n<=rom.length;
    const eq=(p,...ops)=>fit(p,ops.length*2)&&ops.every((op,i)=>h(p+2*i)===op);
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800
        ?p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const literal=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|(r<<8)))return -1;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?w(q):-1;
    };
    function dispatch(p){
        if(!fit(p,32)||!eq(p,0xb510,0x4b06)||(h(p+4)&0xff00)!==0x2400||
            !eq(p+6,0x5f0a,0x0092,0x18d2,0x6812)||!eq(bl(p+14),0x4710)||
            !eq(p+18,0x0600,0x0e00,0xbc10,0xbc02,0x4708))return null;
        const field=h(p+4)&255,base=literal(p+2,3)-BASE;
        if(field<2||field>62||(field&1)||(base&3)||!fit(base,16))return null;
        return {field,base,veneer:bl(p+14)};
    }
    function wrapper(p){
        if(!fit(p,36)||!eq(p,0xb500,0x1c01)||(h(p+4)&0xff00)!==0x2000||
            !eq(p+6,0x5e0a,0x00d0,0x1880,0x0080,0x4a03,0x1880,0x4a03)||
            !eq(p+24,0xbc01,0x4700)||literal(p+18,2)!==BASE+p+37)return null;
        const field=h(p+4)&255,root=literal(p+14,2),owner=bl(p+20);
        if(!field||field>62||(field&1)||(root&3)||root<0x02000000||root+36>0x02040000||
            !eq(owner,0xb570,0x1c04,0x1c0d,0x1c16))return null;
        // Verify owner forwards the same receiver and phase state to BX R6,
        // then loops while its low-byte return value requests another phase.
        if(![8,16,22,36].every(d=>fit(bl(owner+d),2))||
            !eq(owner+12,0x1c20,0x1c29)||!eq(owner+20,0x1c20)||
            !eq(owner+26,0x0600,0x2800,0xd004,0x1c20,0x1c29)||
            !eq(owner+40,0xe00a,0x7860,0x07c0,0x2800,0xd106,0x1c20,0x1c29)||!eq(bl(owner+54),0x4730)||
            !eq(owner+58,0x0600,0x2800,0xd1f8))return null;
        return {field,root,owner};
    }
    // Two seven-phase variants share the same owner and six callbacks.
    // Slot 5 selects a different animation, not a different state
    // protocol. The post-vector four-byte stack selector is independent
    // evidence of the physical end, not an assumed null terminator.
    function seven(p,d,o){
        const second=p+68,n=dispatch(second),other=wrapper(second-36),
            {base,field,veneer}=d,off=field<<5;
        if(!n||!other||n.base!==base+28||n.field!==field||n.veneer!==veneer||
            other.field!==o.field||other.root!==o.root||other.owner!==o.owner||!fit(base,60))return null;
        const a=second+32,b=a+20,c=b+44,e0=c+60,e=e0+32,f=e+76,f2=f+48,g=f2+48,
            one=[a,b,c,e0,e,f,g],two=[a,b,c,e0,e,f2,g];
        if(!fit(a,g+40-a)||one.some((t,i)=>w(base+4*i)!==BASE+t+1)||
            two.some((t,i)=>w(base+28+4*i)!==BASE+t+1))return null;
        const init=bl(a+4),poll=bl(c+4),mode=bl(b+12),start=bl(b+26),
            random=bl(c+16),copy=bl(e+14),shortData=literal(e+8,1);
        if(![mode,start,poll,random,bl(c+36),bl(e0+6),bl(e+36),bl(e+48)].every(x=>fit(x,2))||
            shortData!==BASE+base+56||bl(e+18)!==random||
            !eq(init,0x7803,0x2203,0x4252,0x401a,0x2341,0x425b,0x401a,0x237f,0x401a,0x7002,
                0x22ff,0x7702,0x2000,0x8008|off,0x4770)||
            !eq(copy,0xb530,0x1c05,0x1c2c,0x1c0b,0x2a0f,0xd919)||
            !eq(copy+64,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c01,0x7818,0x7020,0x3301,0x3401,
                0x3a01,0x428a,0xd1f8,0x1c28,0xbd30))return null;
        if(!eq(a,0xb510,0x1c0c)||!eq(a+8,0x2001,0x8020|off,0xbc10,0xbc02,0x4708,0)||
            !eq(b,0xb530,0x1c04,0x1c0d,0x7e20,0x0700,0x0f00)||
            !eq(b+16,0x1c02,0x0612,0x0e12,0x1c20,0x1c29)||
            !eq(b+30,0x2002,0x8028|off,0x2001,0xbc30,0xbc02,0x4708,0)||
            !eq(c,0xb570,0x1c0e)||!eq(c+8,0x0600,0x2800,0xd012)||
            !eq(c+20,0x2403,0x1c21,0x4001,0x0049,0x1949,0x2000,0x5e09,0x1c30)||
            !eq(c+40,0x8034|off,0x2001,0xe003,0)||
            !eq(c+52,0x2000,0xbc70,0xbc02,0x4708)||
            !eq(e0,0xb510,0x1c0c,0x1c20)||
            !eq(e0+10,0x0600,0x2800,0xd101,0x2000,0xe002,0x2004,0x8020|off,0x2001,0xbc10,0xbc02,0x4708))
            return null;
        const chooser=literal(c+14,5)-BASE;
        if((chooser&1)||!fit(chooser,8)||!eq(e,0xb570,0xb081,0x1c05,0x1c0e)||
            !eq(e+10,0x4668,0x2204)||
            !eq(e+22,0x2103,0x4001,0x466a,0x1850,0x7804,0x1c28,0x1c21)||
            !eq(e+40,0x2005,0x8030|off,0x1c28,0x1c21)||
            !eq(e+52,0x0600,0x2800,0xd001,0x2001,0x8030|off,0x2001,0xb001,0xbc70,0xbc02,0x4708))
            return null;
        for(const x of [f,f2]){
            if(!eq(x,0xb530,0x1c04,0x1c0d,0x7e20,0x0900)||!fit(bl(x+10),2)||
                !eq(x+14,0x1c02,0x0612,0x0e12,0x1c20,0x1c29)||bl(x+24)!==start||
                !eq(x+28,0x7820,0x2102,0x4308,0x7020,0x2006,0x8028|off,0x2001,0xbc30,0xbc02,0x4708))
                return null;
        }
        if(bl(f+10)===bl(f2+10)||!eq(g,0xb530,0x1c04,0x1c0d)||bl(g+6)!==poll||
            !eq(g+10,0x0600,0x2800,0xd006,0x7820,0x2103,0x4249,0x4001,0x7021,
                0x2001,0x8028|off,0x2000,0xbc30,0xbc02,0x4708,0))return null;
        const overlap=(x,n,y,m)=>x<y+m&&y<x+n,
            live=[[p-36,g+40-(p-36)],[o.owner,64],[init,30],[copy,94],[veneer,2],[chooser,8]];
        const helpers=[mode,start,poll,random,bl(c+36),bl(e0+6),bl(e+36),bl(e+48),bl(f+10),bl(f2+10)];
        if(live.some(([x,n],i)=>overlap(base,60,x,n)||
            live.slice(i+1).some(([y,m])=>overlap(x,n,y,m)))||
            helpers.some(q=>overlap(base,60,q,2)||live.some(([x,n])=>overlap(x,n,q,2))))return null;
        return [one,two];
    }
    // Sibling 5/7 phase machines. Close each native table separately:
    // the physical seam itself looks exactly like another Thumb pointer.
    function fiveSeven(p,d,o){
        const second=p+0x140,third=p+0x2c4,n=dispatch(second),m=dispatch(third),
            own2=wrapper(second-36),own3=wrapper(third-36),{base,field,veneer}=d,off=field<<5;
        if(!n||!m||!own2||!own3||n.base!==base+20||m.base!==base+52||
            [n,m].some(x=>x.field!==field||x.veneer!==veneer)||
            [own2,own3].some(x=>x.field!==o.field||x.root!==o.root||x.owner!==o.owner)||
            !fit(base,56)||base<p+0x2e4&&p-36<base+56)return null;
        const one=[32,52,96,164,212].map(x=>p+x),two=[32,52,96,156,188,264,312].map(x=>second+x);
        if(one.some((x,i)=>w(base+4*i)!==BASE+x+1)||two.some((x,i)=>w(base+20+4*i)!==BASE+x+1))return null;
        const [a,b,c,e,f]=one,[g,h,j,k,l,s,t]=two;
        const init=bl(a+4),start=bl(b+26),poll=bl(c+6),select=literal(c+16,4);
        if(!eq(init,0x7803,0x2203,0x4252,0x401a,0x2341,0x425b,0x401a,0x237f,0x401a,0x7002,
            0x22ff,0x7702,0x2000,0x8008|off,0x4770)||
            !fit(start,2)||!fit(poll,2)||select!==literal(j+14,5)||!fit(select-BASE,8)||
            !fit(bl(b+12),2)||bl(h+12)!==bl(b+12)||bl(h+26)!==start||bl(j+4)!==poll||
            litOverlap(select-BASE,8,base,56)||
            [a,g].some(q=>!eq(q,0xb510,0x1c0c)||bl(q+4)!==init||
                !eq(q+8,0x2001,0x8020|off,0xbc10,0xbc02,0x4708,0))||
            [b,h].some(q=>!eq(q,0xb530,0x1c04,0x1c0d,0x7e20,0x0700,0x0f00)||
                !eq(q+16,0x1c02,0x0612,0x0e12,0x1c20,0x1c29)||
                !eq(q+30,0x2002,0x8028|off,0x2001,0xbc30,0xbc02,0x4708,0)))return null;
        if(!eq(c,0xb5f0,0x1c06,0x1c0f)||!eq(c+10,0x0600,0x2800,0xd012)||
            !eq(c+22,0x2503,0x1c29,0x4001,0x0049,0x1909,0x2000,0x5e09,0x1c38)||
            !eq(c+42,0x7831,0x2003,0x4240,0x4008,0x7030,0x803d|off,0x2000,0xbcf0,0xbc02,0x4708,0)||
            !eq(e,0xb530,0x1c04,0x1c0d,0x1c28)||!eq(e+12,0x0600,0x2800,0xd105,0x1c20)||
            !eq(e+24,0x0600,0x2800,0xd003,0x2004,0x8028|off,0x2001,0xe000,0x2000,0xbc30,0xbc02,0x4708,0)||
            !eq(f,0xb530,0xb081,0x1c04,0x1c0d)||!eq(f+10,0x4668,0x2204)||
            !eq(f+18,0x1c20,0x2100)||!eq(f+26,0x0600,0x0e01,0x2900,0xd106)||
            !eq(f+38,0x2103,0x4001,0x466a,0x1850,0x7801,0x1c20)||
            !eq(f+54,0x2001,0x8028|off,0xb001,0xbc30,0xbc02,0x4708,0)||
            !eq(j,0xb570,0x1c0e)||!eq(j+8,0x0600,0x2800,0xd012)||
            !eq(j+20,0x2403,0x1c21,0x4001,0x0049,0x1949,0x2000,0x5e09,0x1c30)||
            !eq(j+40,0x8034|off,0x2001,0xe003,0)||!eq(j+52,0x2000,0xbc70,0xbc02,0x4708)||
            !eq(k,0xb510,0x1c0c,0x1c20)||bl(k+6)!==bl(e+8)||
            !eq(k+10,0x0600,0x2800,0xd101,0x2000,0xe002,0x2004,0x8020|off,0x2001,0xbc10,0xbc02,0x4708)||
            !eq(l,0xb5f0,0xb081,0x1c05,0x1c0e)||literal(l+8,1)!==BASE+base+48||
            !eq(l+10,0x4668,0x2202)||!eq(l+22,0x2701,0x1c39,0x4001,0x466a,0x1850,0x7804,0x1c28,0x1c21)||
            !eq(l+42,0x2005,0x8030|off,0x1c28,0x1c21)||
            !eq(l+54,0x0600,0x2800,0xd000,0x8037|off,0x2001,0xb001,0xbcf0,0xbc02,0x4708)||
            !eq(s,0xb530,0x1c04,0x1c0d,0x7e20,0x0900)||bl(s+24)!==start||
            !eq(s+14,0x1c02,0x0612,0x0e12,0x1c20,0x1c29)||
            !eq(s+28,0x7820,0x2102,0x4308,0x7020,0x2006,0x8028|off,0x2001,0xbc30,0xbc02,0x4708)||
            !eq(t,0xb530,0x1c04,0x1c0d)||bl(t+6)!==poll||
            !eq(t+10,0x0600,0x2800,0xd006,0x7820,0x2103,0x4249,0x4001,0x7021,
                0x2001,0x8028|off,0x2000,0xbc30,0xbc02,0x4708,0))return null;
        const copy=bl(l+14);
        if(bl(f+14)!==copy||!eq(copy,0xb530,0x1c05,0x1c2c,0x1c0b,0x2a0f,0xd919)||
            !eq(copy+64,0x3a01,0x2001,0x4240,0x4282,0xd007,0x1c01,0x7818,0x7020,0x3301,0x3401,
                0x3a01,0x428a,0xd1f8,0x1c28,0xbd30))return null;
        const helpers=[init,start,poll,copy,veneer,o.owner,bl(c+18),bl(c+38),bl(e+8),bl(e+20),
            bl(f+22),bl(f+34),bl(f+50),bl(j+16),bl(j+36),bl(l+18),bl(l+50),bl(s+10)];
        if(helpers.some(q=>!fit(q,2)||litOverlap(q,2,base,56)))return null;
        return [{start:p,base,rows:one},{start:second,base:base+20,rows:two}];
    }
    const litOverlap=(a,n,b,m)=>a<b+m&&b<a+n;
    const banks=new Map(),sites=new Map(),targets=new Set();
    for(const load of find(rom,0xffff,0x6812,HEADER+48,rom.length-150)){
        const p=load-12,d=dispatch(p),owner=wrapper(p-36);
        if(!d||!owner||owner.field+2!==d.field)continue;
        const {base,field,veneer}=d,off=field<<5;
        const split=fiveSeven(p,d,owner);
        if(split&&split.every(x=>!banks.has(BASE+x.base))){
            for(const {start,base,rows} of split){
                const address=BASE+base, words=rows.map(t=>BASE+t+1);
                banks.set(address,words);
                sites.set(BASE+start+12,{base:address,reg:2,address:2,provedPhase:true,phaseCount:words.length,baseRegister:3});
                for(const t of words)targets.add(t);
            }
            continue;
        }
        const paired=seven(p,d,owner);
        if(paired&&!banks.has(BASE+base)&&!banks.has(BASE+base+28)){
            for(const [i,rs] of paired.entries()){
                const address=BASE+base+28*i,rows=rs.map(t=>BASE+t+1);
                banks.set(address,rows);
                sites.set(BASE+load+68*i,{base:address,reg:2,address:2,provedPhase:true,baseRegister:3});
                for(const t of rows)targets.add(t);
            }
            continue;
        }
        if(banks.has(BASE+base)||(base<p+156&&p-36<base+16))continue;
        const a=p+32,b=a+44,c=b+32,next=c+16,neighbor=dispatch(next+36),o2=wrapper(next);
        if(!neighbor||neighbor.base!==base+12||neighbor.field!==field||neighbor.veneer!==veneer||
            !o2||o2.field!==owner.field||o2.owner!==owner.owner||o2.root!==owner.root)continue;
        if(![a,b,c].every((t,i)=>w(base+4*i)===BASE+t+1))continue;
        if(!eq(a,0xb530,0x1c04,0x1c0d)||!eq(a+10,0x7e20,0x0700,0x0f00)||
            !eq(a+20,0x1c02,0x0612,0x0e12,0x1c20,0x1c29)||
            !eq(a+34,0x2001,0x8028|off,0xbc30,0xbc02,0x4708))continue;
        const init=bl(a+6),selector=bl(a+16),start=bl(a+30);
        if(!eq(init,0x7803,0x2203,0x4252,0x401a,0x2341,0x425b,0x401a,0x237f,0x401a,0x7002,
            0x22ff,0x7702,0x2000,0x8008|off,0x4770)||
            !eq(selector,0xb510,0xb082,0x0600,0x0e04)||!eq(start,0xb510,0x1c03,0x0612,0x0e14))continue;
        if(!eq(b,0xb510,0x1c0c)||!eq(bl(b+4),0xb530,0x1c04,0x1c0d)||
            !eq(b+8,0x0600,0x2800,0xd101,0x2000,0xe002,0x2002,0x8020|off,0x2001,0xbc10,0xbc02,0x4708,0)||
            !eq(c,0x7802,0x2103,0x4249,0x4011,0x7001,0x2000,0x4770,0))continue;
        const rows=[a,b,c].map(t=>BASE+t+1);
        banks.set(BASE+base,rows);
        sites.set(BASE+load,{base:BASE+base,reg:2,address:2});
        for(const t of rows)targets.add(t);
    }
    return {banks,sites,targets};
}

module.exports={prepare};
