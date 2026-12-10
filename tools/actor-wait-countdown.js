"use strict";
const ROM=0x08000000,HEADER=0xc0,hex=x=>"0x"+(x>>>0).toString(16);
const overlaps=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(a,n)=>(a>=0x02000000&&a<=0x02040000-n)||(a>=0x03000000&&a<=0x03008000-n);

function proveArms(rom,phase){
    if(!(phase?.sites instanceof Map)||!(phase.banks instanceof Map))return [];
    const find=require("./halfword-candidates"),h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p);
    const fit=(p,n)=>p>=HEADER&&p<=rom.length-n;
    const eq=(p,...a)=>fit(p,2*a.length)&&a.every((x,i)=>h(p+2*i)===x);
    const lit=(p,r)=>{
        if(!fit(p,2)||(h(p)&0xff00)!==(0x4800|r<<8))return null;
        const q=((p+4)&~3)+4*(h(p)&255);
        return fit(q,4)?w(q):null;
    };
    const bl=p=>fit(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const arenas=new Map(),resets=[];
    // Independent sprite scheduler reads an active 68×64 row and calls
    // its callback with the same physical row in R0.
    for(const p of find(rom,0xffff,0x69e1,HEADER+30,rom.length-40)){
        const f=p-30,base=lit(f+12,1);
        if(base===null||(base&3)||!ram(base,64*68)||
            !eq(f,0xb5f0,0x2600,0x2701,0x0130,0x1980,0x0080)||
            !eq(f+14,0x1844,0x1c25,0x353e,0x7829,0x1c38,0x4008,0x2800,0xd00b,0x69e1,0x1c20)||
            !eq(bl(p+4),0x4708)||!eq(f+54,0x1c70,0x0600,0x0e06,0x2e3f,0xd9e2,0xbcf0,0xbc01,0x4700))continue;
        if(arenas.has(base)||arenas.size>=8)return [];
        arenas.set(base,[f,70]);
    }
    if(!arenas.size)return [];
    // Independently recover the simultaneous movement publication and reset.
    // The caller's object+4 ordinal is reread unchanged for both sprite writes.
    for(const q of find(rom,0xffff,0x8603,HEADER+60,rom.length-1)){
        const p=q-60,arena=lit(p+20,4),vector=lit(p+38,2);
        if(!arenas.has(arena)||vector===null||(vector&3)||!fit(vector-ROM,4)||
            !eq(p,0xb510,0x4684,0x0609,0x0e09,0x2300,0x7181,0x3021,0x7003,0x3001,0x7003)||
            !eq(p+22,0x4660,0x7902,0x0110,0x1880,0x0080,0x1c22,0x321c,0x1880)||
            !eq(p+40,0x0089,0x1889,0x6809,0x6001,0x4660,0x7901,0x0108,0x1840,0x0080,0x1900,
                0x8603,0xbc10,0xbc01,0x4700))continue;
        resets.push({arena,vector,p});
        if(resets.length>16)return [];
    }
    const out=[];
    for(const [site,a] of phase.sites){
        if(a?.provedPhase!==true||a.reg!==2||a.address!==2||a.baseRegister!==3)continue;
        const b=phase.sites.get(site+68),one=phase.banks.get(a.base),two=phase.banks.get(a.base+28);
        if(b?.provedPhase!==true||b.base!==a.base+28||b.reg!==2||b.address!==2||b.baseRegister!==3||
            !Array.isArray(one)||!Array.isArray(two)||one.length!==7||two.length!==7||
            one.some((v,i)=>i!==5?v!==two[i]:v===two[i]))continue;
        const p=site-ROM-12,other=p+68,y=p-36,z=other-36;
        const checked=(x,y,base)=>eq(x,0xb510,0x4b06,0x2430,0x5f0a,0x0092,0x18d2,0x6812)&&
            lit(x+2,3)===base&&eq(bl(x+14),0x4710)&&eq(x+18,0x0600,0x0e00,0xbc10,0xbc02,0x4708)&&
            eq(y,0xb500,0x1c01,0x202e,0x5e0a,0x00d0,0x1880,0x0080,0x4a03,0x1880,0x4a03)&&
            lit(y+18,2)===((ROM+x)|1)&&eq(y+24,0xbc01,0x4700);
        if(!checked(p,y,a.base)||!checked(other,z,b.base)||
            bl(y+20)<HEADER||bl(y+20)!==bl(z+20))continue;
        const obj=lit(y+14,2),entry=one[2],row1=(ROM+y)|1,row2=(ROM+z)|1,tab=a.base-ROM;
        if(obj===null||obj!==lit(z+14,2)||!ram(obj,36)||
            !(entry&1)||!fit(tab,56)||w(tab+8)!==entry||w(tab+36)!==entry)continue;
        const owners=resets.filter(({arena,vector,p})=>{
            if(overlaps(arena,64*68,obj,36))return false;
            const v=vector-ROM,matches=[];
            for(let i=0;i<256&&fit(v+4*i,4);i++){
                const value=w(v+4*i);
                if(value===row1||value===row2)matches.push({value,at:v+4*i});
            }
            // The selector is independently u8. Only these two producer
            // cells are identified; the scan conveys no other table authority.
            return matches.length===2&&matches[0].value!==matches[1].value&&
                !matches.some(x=>overlaps(x.at,4,p,68)||overlaps(x.at,4,...arenas.get(arena))||
                    overlaps(x.at,4,y,136)||overlaps(x.at,4,tab,56));
        });
        if(owners.length!==1)continue;
        for(const x of [p,other])out.push({entry,spriteBase:owners[0].arena,slots:64,stride:68,returnLink:(ROM+x+18)|1});
        if(out.length>128)return [];
    }
    return out;
}

// Opt-in recognizer. Arm records must come from an independently proved
// actor callback/arena catalog, not from scanning for pointer-looking words.
// 'intersects' is a late role fence over canonical cartridge byte intervals;
// false means no known conflict, not a claim to have decoded the whole ROM.
function prepare(rom,arms,intersects){
    const sites=new Map(),plans=[];
    if(!Array.isArray(arms)||arms.length>128||typeof intersects!=="function")return {sites,plans};
    const h=p=>rom.readUInt16LE(p),w=p=>rom.readUInt32LE(p),fits=(p,n)=>p>=HEADER&&p<=rom.length-n;
    const eq=(p,...seq)=>fits(p,2*seq.length)&&seq.every((op,i)=>h(p+2*i)===op);
    const lit=(p,reg)=>{
        if(!fits(p,2)||(h(p)&0xff00)!==(0x4800|reg<<8))return null;
        const at=((p+4)&~3)+4*(h(p)&255);
        return fits(at,4)?{at,value:w(at)}:null;
    };
    const bl=p=>fits(p,4)&&(h(p)&0xf800)===0xf000&&(h(p+2)&0xf800)===0xf800?
        p+4+((h(p)<<21)>>9)+2*(h(p+2)&2047):-1;
    const ready=(p,spans)=>{
        const vector=lit(p+6,1),thunk=bl(p+30);
        if(!vector||vector.at!==p+44||(vector.value&3)||!fits(vector.value-ROM,4)||
            !eq(thunk,0x4710)||!eq(p,0xb530,0x1c04,0x1c0d)||
            !eq(p+8,0x7f20,0x0080,0x1840,0x2232,0x5ea9,0x6800,0x0089,0x1809,0x680a,0x1c20,0x1c29)||
            !eq(p+34,0x0600,0x2800,0xd103,0x2000,0xe006)||
            !eq(p+48,0x20ff,0x7720,0x2000,0x8668,0x2001,0xbc30,0xbc02,0x4708))return false;
        // Recognize the predicate's native call and return handling; the
        // nested callback/vector stays ordinary and this plan grants it nothing.
        spans.push([p,64],[thunk,2],[vector.value-ROM,4]);
        return true;
    };
    const rng=(p,spans)=>{
        const seed=lit(p,2),mul=lit(p+4,0),add=lit(p+8,1);
        if(!seed||!mul||!add||(seed.value&3)||!ram(seed.value,4)||
            !(mul.value&1)||!(add.value&1)||!eq(p+2,0x6811)||!eq(p+6,0x4348)||
            !eq(p+10,0x1840,0x6010,0x0c00,0x4770))return false;
        spans.push([p,18],...[seed,mul,add].map(x=>[x.at,4]));
        return true;
    };
    const owners=new Map();
    for(const arm of arms){
        if(!arm)continue;
        const group=owners.get(arm.entry)??[];
        group.push(arm);owners.set(arm.entry,group);
    }
    for(const group of owners.values()){
        const {entry,spriteBase,slots,stride,returnLink}=group[0];
        if(![entry,spriteBase,slots,stride,returnLink].every(Number.isInteger)||
            !(entry&1)||!(returnLink&1)||!fits(returnLink-ROM-1,2)||
            (spriteBase&3)||stride<54||stride>256||(stride&3)||slots<1||slots>64||
            !ram(spriteBase,stride*slots))continue;
        const links=[...new Set(group.map(g=>g.returnLink))];
        if(links.length!==group.length||links.length>2||group.some(g=>g.spriteBase!==spriteBase||
            g.slots!==slots||g.stride!==stride)||links.some(l=>!Number.isInteger(l)||!(l&1)||!fits(l-ROM-1,2)))continue;
        const p=entry-ROM-1,table=lit(p+14,5),producer=bl(p+36);
        if(!table||table.at!==p+48||!eq(p,0xb570,0x1c0e)||
            !eq(p+8,0x0600,0x2800,0xd012)||!eq(p+20,0x2403,0x1c21,0x4001,0x0049,0x1949,0x2000,0x5e09,0x1c30)||
            !eq(p+40,0x8634,0x2001,0xe003)||!eq(p+52,0x2000,0xbc70,0xbc02,0x4708)||
            !eq(producer,0x8681,0x4770))continue;
        const spans=[[p,60],[producer,4]],off=table.value-ROM;
        if(!ready(bl(p+4),spans)||!rng(bl(p+16),spans)||
            (off&1)||!fits(off,8)||spans.some(([s,n])=>overlaps(off,8,s,n))||
            intersects(table.value,8)!==false)continue;
        const words=[0,2,4,6].map(d=>h(off+d));
        // A countdown decrements u16 until zero. This family proves only
        // positive representable signed delays, not wraparound or sentinels.
        if(words.some(x=>x===0||x>0x7fff))continue;
        const site=ROM+p+32;
        if(sites.has(site))return {sites:new Map(),plans:[]};
        const rngLink=(ROM+p+20)|1,base=hex(table.value);
        let c="int sprite=R[6]-"+hex(spriteBase)+";"+
            "if(R[14]=="+hex(rngLink)+"&&R[5]=="+base+"&&R[4]==3&&R[0]==0&&sprite>=0&&sprite<"+
            stride*slots+"&&sprite%"+stride+"==0){int link=g.copyStackWord(12);if("+
            links.map(l=>"link=="+hex(l)).join("||")+"){switch(R[1]){";
        words.forEach((v,i)=>c+="case "+hex(table.value+2*i)+":R[1]=(short)g.readProvedCartHalf(R[1],"+v+");break;");
        c+="default:R[1]=g.ldrsh(R[1]+R[0]);break;}}else R[1]=g.ldrsh(R[1]+R[0]);}else R[1]=g.ldrsh(R[1]+R[0]);";
        sites.set(site,"{"+c+"}");
        plans.push({site,base:table.value,bytes:8});
    }
    return {sites,plans};
}
module.exports={prepare,proveArms};
