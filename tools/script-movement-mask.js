"use strict";
const ROM=0x08000000,hex=x=>"0x"+(x>>>0).toString(16);
const over=(a,n,b,m)=>a<b+m&&b<a+n;
const ram=(p,n)=>(p>=0x02000000&&p<=0x02040000-n)||(p>=0x03000000&&p<=0x03008000-n);

// The caller supplies phase-qualified movement records. Reconstruct
// the original scheduler, publication and wait corridors independently
// before assigning a role to any particular load of the shared table.
function prove(rom,proofs){
    const out=[],seen=new Set();
    if(!Array.isArray(proofs)||!proofs.length||proofs.length>256)return out;
    const ok=(a,n)=>Number.isInteger(a)&&a>=ROM+0xc0&&a<=ROM+rom.length-n;
    const h=a=>rom.readUInt16LE(a-ROM),w=a=>rom.readUInt32LE(a-ROM);
    const eq=(a,v)=>!(a&1)&&ok(a,v.length*2)&&v.every((x,i)=>h(a+2*i)===x);
    const bl=a=>ok(a,4)&&(h(a)&0xf800)===0xf000&&(h(a+2)&0xf800)===0xf800?
        a+4+((h(a)<<21)>>9)+2*(h(a+2)&2047):-1;
    const lit=(a,r)=>{
        if(!ok(a,2)||(h(a)&0xff00)!==(0x4800|r<<8))return null;
        const at=((a+4)&~3)+4*(h(a)&255);
        return ok(at,4)?{at,v:w(at)}:null;
    };
    const link=p=>(p+4)|1;
    for(let i=0;i<proofs.length;i++){
        const p=proofs[i];
        if(p?.kind!=="offline-structure-only"||p.movement?.role!=="single-counted-sprite-action-then-terminal"||
            p.object?.id!==255||p.task?.slots!==16||p.task.stride!==4||!(p.task.callback&1))continue;
        const main=p.task.callback-1,work=p.task.worker,start=p.task.setup,wf=p.wait?.handler&~1,
            check=bl(work+26),set=bl(work+82),assign=bl(start+66),publish=bl(assign+84),clear=bl(publish+30),
            mask=lit(check+18,0),clearMask=lit(clear+6,2),setMask=lit(set+16,0);
        if(!mask||!clearMask||!setMask||mask.v!==clearMask.v||mask.v!==setMask.v||
            (mask.v&3)||!ok(mask.v,64)||over(mask.v,64,p.movement.start,2))continue;
        let oneHot=true;
        for(let k=0;k<16;k++)if(w(mask.v+4*k)!==(1<<k)){oneHot=false;break;}
        if(!oneHot)continue;
        const arena=lit(check+8,3),setArena=lit(set+6,3),clearArena=lit(clear+20,3);
        if(!arena||(arena.v&3)||!ram(arena.v,640)||setArena?.v!==arena.v||clearArena?.v!==arena.v)continue;
        if(!eq(check,[0xb500,0x0600,0x0e00,0x0609])||!eq(check+10,[0x0082,0x1812,0x00d2,0x18d2])||
            !eq(check+20,[0x0d89,0x1809,0x6808,0x8911,0x4008,0x2800,0xd106,0x2000,0xe005])||
            !eq(check+48,[0x2001,0xbc02,0x4708])||
            !eq(set,[0x0600,0x0e00,0x0609])||!eq(set+8,[0x0082,0x1812,0x00d2,0x18d2])||
            !eq(set+18,[0x0d89,0x1809,0x6808,0x8911,0x4308,0x8110,0x4770])||
            !eq(clear,[0x0600,0x0e00,0x0609])||
            !eq(clear+8,[0x0d89,0x1889,0x680a,0x43d2,0x0412,0x0c12])||
            !eq(clear+22,[0x0081,0x1809,0x00c9,0x18c9,0x8908,0x4002,0x810a,0x4770]))continue;
        // Live task ID/slot in R7/R8, not an unbound table index.
        if(!eq(main,[0xb5f0,0xb081,0x0600,0x0e07,0x2500,0x466e,0x1c38,0x1c29,0x466a])||
            !eq(main+22,[0x7830,0x28ff,0xd009,0x1c04,0x1c28])||
            !eq(main+36,[0x1c03,0x1c38,0x1c29,0x1c22])||bl(main+44)!==work||
            !eq(main+48,[0x1c68,0x0600,0x0e05,0x2d0f,0xd9e8,0xb001,0xbcf0,0xbc01,0x4700])||
            !eq(work,[0xb5f0,0x4647,0xb480,0x1c1e,0x0600,0x0e00,0x1c07,0x0609,0x0e0d,0x46a8,0x0612,0x0e14,0x1c29])||
            !eq(work+30,[0x0600,0x0e00,0x2801,0xd029])||p.task.read!==work+72||
            !eq(work+72,[0x7831,0x29fe,0xd10a,0x1c38,0x1c29]))continue;
        // Both the previous-slot probe and fresh allocation branch are
        // bounded by the same physical slot scan and explicit miss 16.
        const slotScan=bl(assign+26);
        if(bl(assign+42)!==check||bl(assign+64)!==slotScan||
            !eq(assign,[0xb5f0,0x464f,0x4646,0xb4c0,0x4691,0x0600,0x0e05,0x1c2f,
                0x0609,0x0e0e,0x46b0,0x1c28,0x1c31])||
            !eq(assign+30,[0x0600,0x0e04,0x2c10,0xd00a,0x1c28,0x1c21])||
            !eq(assign+60,[0x1c38,0x21ff])||
            !eq(assign+68,[0x0600,0x0e04,0x2c10,0xd007,0x1c38,0x1c21,0x4642,0x464b])||
            !eq(slotScan,[0xb500,0x0600,0x0e00,0x0609,0x0e0b,0x0081,0x1809,0x00c9])||
            lit(slotScan+16,0)?.v!==arena.v+8||
            !eq(slotScan+18,[0x1809,0x3102,0x2200,0x7808,0x4298,0xd104,0x1c10,0xe009])||
            !eq(slotScan+40,[0x1c50,0x0600,0x0e02,0x3101,0x2a0f,0xd9f1,0x2010,0xbc02,0x4708])||
            !eq(publish,[0xb570,0x4646,0xb440,0x1c05,0x1c0c,0x1c16,0x4698,0x062d,0x0e2d,0x0624,0x0e24,
                0x0636,0x0e36,0x1c28,0x1c21]))continue;
        const waitNative=(p.wait?.continuation??0)&~1,waiting=bl(waitNative+14);
        if(!eq(wf,[0xb510,0x1c04])||lit(wf+48,1)?.v!==(waitNative|1)||
            !eq(waitNative,[0xb500])||!eq(waitNative+18,[0x0600,0x0e00,0xbc02,0x4708])||
            !eq(waiting,[0xb510,0xb081])||bl(waiting+42)!==slotScan||bl(waiting+56)!==check||
            !eq(waiting+32,[0x0600,0x0e04,0x4668,0x7801,0x1c20])||
            !eq(waiting+46,[0x0600,0x0e01,0x2910,0xd005,0x1c20]))continue;
        const code=[[clear,38],[check,54],[set,32],[main,66],[work,132],[assign,106],[publish,62],
            [slotScan,58],[waiting,68],[waitNative,26],[wf,64]];
        const pools=[mask,clearMask,setMask,arena,setArena,clearArena];
        if(code.some(([a,n])=>over(mask.v,64,a,n))||pools.some(x=>over(mask.v,64,x.at,4)))continue;
        const hit={base:mask.v,taskArena:arena.v,
            clear:{site:clear+12,link:link(publish+30)},
            check:{site:check+24,worker:link(work+26),existing:link(assign+42),wait:link(waiting+56)},
            set:{site:set+22,link:link(work+82)}};
        const key=JSON.stringify(hit);
        if(!seen.has(key)){seen.add(key);out.push(hit);}
    }
    return out;
}

function prepare(proofs,isProtected){
    const sites=new Map(),roles=[];
    if(!Array.isArray(proofs)||proofs.length>256||typeof isProtected!=="function")return {sites,roles};
    const bySite=new Map(),conflicts=new Set();
    for(let i=0;i<proofs.length;i++){
        const p=proofs[i];
        if(isProtected(p.base,64)!==false)continue;
        const table=hex(p.base),arena=hex(p.taskArena);
        const task=(r)=>"(R["+r+"]>=0&&R["+r+"]<16&&R[2]=="+arena+"+40*R["+r+"])";
        const link=x=>"R[14]=="+hex(x);
        const live=[
            {a:p.clear.site,d:2,cond:"R[2]=="+table+"&&"+link(p.clear.link)+
                "&&R[0]>=0&&R[0]<16&&R[0]==R[5]&&R[4]==slot"},
            {a:p.check.site,d:0,cond:"R[0]=="+table+"&&(("+link(p.check.worker)+"&&"+task(7)+"&&R[8]==slot)||("+
                link(p.check.existing)+"&&"+task(5)+"&&R[4]==slot)||("+link(p.check.wait)+"&&"+task(4)+"))"},
            {a:p.set.site,d:0,cond:"R[0]=="+table+"&&"+link(p.set.link)+"&&"+task(7)+"&&R[8]==slot"}
        ];
        for(let j=0;j<live.length;j++){
            const {a,d,cond}=live[j];
            const guard="{int off=R[1]-"+table+";int slot=off>>>2;if(off>=0&&off<64&&(off&3)==0&&"+cond+
                ")R["+d+"]=g.readProvedCartWord(R[1],1<<slot);else R["+d+"]=g.rw(R[1]);}";
            if(bySite.has(a)&&bySite.get(a)!==guard)conflicts.add(a);
            bySite.set(a,guard);
        }
        roles.push(p);
    }
    if(conflicts.size)return {sites,roles:[]};
    bySite.forEach((v,a)=>sites.set(a,v));
    return {sites,roles};
}
module.exports={prove,prepare};
